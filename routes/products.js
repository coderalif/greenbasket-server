const express = require("express");
const mongoose = require("mongoose");
const Product = require("../models/Product");
const Store = require("../models/Store");
const { GROCERY_CATEGORIES } = require("../models/Product");
const { verifyToken, requireRole } = require("../middleware/auth");

const router = express.Router();

// Escapes special regex characters so user search input never breaks MongoDB regex queries
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /api/products/categories
 * Aggregates available grocery categories along with active product counts.
 */
router.get("/categories", async (_req, res) => {
  const counts = await Product.aggregate([
    {
      $group: {
        _id: "$category",
        count: { $sum: 1 },
        inStockCount: {
          $sum: { $cond: [{ $gt: ["$stock", 0] }, 1, 0] },
        },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const countMap = new Map(counts.map((item) => [item._id, item]));
  const categories = GROCERY_CATEGORIES.map((name) => ({
    name,
    count: countMap.get(name)?.count || 0,
    inStockCount: countMap.get(name)?.inStockCount || 0,
  }));

  return res.status(200).json({
    success: true,
    categories,
  });
});

/**
 * GET /api/products
 * Public product listing with advanced search, filtering, sorting, and pagination.
 */
router.get("/", async (req, res) => {
  const {
    search = "",
    category = "",
    storeId = "",
    minPrice = "",
    maxPrice = "",
    inStock = "",
    onSale = "",
    featured = "",
    sort = "newest",
    page = "1",
    limit = "12",
  } = req.query;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
  const skip = (pageNum - 1) * limitNum;

  const matchStage = {};

  if (search && search.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), "i");
    matchStage.$or = [
      { name: pattern },
      { description: pattern },
      { category: pattern },
      { storeName: pattern },
    ];
  }

  if (category && category !== "All") {
    matchStage.category = category;
  }

  if (storeId && storeId.trim() && mongoose.Types.ObjectId.isValid(storeId.trim())) {
    matchStage.storeId = new mongoose.Types.ObjectId(storeId.trim());
  }

  if (inStock === "true") {
    matchStage.stock = { $gt: 0 };
  } else if (inStock === "false") {
    matchStage.stock = 0;
  }

  if (onSale === "true") {
    matchStage.discountPrice = { $ne: null, $gt: 0 };
  }

  if (featured === "true") {
    matchStage.isFeatured = true;
  }

  // Filter by effective selling price (discounted price when present, otherwise regular price)
  const priceConditions = [];
  if (minPrice !== "" && !Number.isNaN(Number(minPrice))) {
    priceConditions.push({
      $gte: [{ $ifNull: ["$discountPrice", "$price"] }, Number(minPrice)],
    });
  }
  if (maxPrice !== "" && !Number.isNaN(Number(maxPrice))) {
    priceConditions.push({
      $lte: [{ $ifNull: ["$discountPrice", "$price"] }, Number(maxPrice)],
    });
  }
  if (priceConditions.length > 0) {
    matchStage.$expr = { $and: priceConditions };
  }

  const sortMap = {
    newest: { createdAt: -1 },
    price_asc: { effectivePrice: 1, createdAt: -1 },
    price_desc: { effectivePrice: -1, createdAt: -1 },
    discount_desc: { discountPercent: -1, createdAt: -1 },
  };

  // Use aggregation pipeline when sorting by computed fields (effectivePrice / discountPercent)
  const useAggregationSort = sort === "price_asc" || sort === "price_desc" || sort === "discount_desc";

  let products = [];
  let totalItems = 0;

  if (useAggregationSort) {
    const pipeline = [
      { $match: matchStage },
      {
        $addFields: {
          effectivePrice: { $ifNull: ["$discountPrice", "$price"] },
          discountPercent: {
            $cond: [
              { $and: [{ $ne: ["$discountPrice", null] }, { $gt: ["$price", 0] }] },
              {
                $multiply: [
                  { $divide: [{ $subtract: ["$price", "$discountPrice"] }, "$price"] },
                  100,
                ],
              },
              0,
            ],
          },
        },
      },
      { $sort: sortMap[sort] },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limitNum }],
          totalCount: [{ $count: "count" }],
        },
      },
    ];

    const [result] = await Product.aggregate(pipeline);
    products = result?.items || [];
    totalItems = result?.totalCount?.[0]?.count || 0;
  } else {
    const [items, count] = await Promise.all([
      Product.find(matchStage).sort(sortMap.newest).skip(skip).limit(limitNum).lean(),
      Product.countDocuments(matchStage),
    ]);
    products = items;
    totalItems = count;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / limitNum));

  return res.status(200).json({
    success: true,
    products,
    pagination: {
      totalItems,
      totalPages,
      currentPage: pageNum,
      limit: limitNum,
    },
  });
});

/**
 * GET /api/products/:id
 * Returns full product details along with store metadata.
 */
router.get("/:id", async (req, res) => {
  const product = await Product.findById(req.params.id).populate(
    "storeId",
    "name address phone logo description isActive"
  );

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found.",
    });
  }

  return res.status(200).json({
    success: true,
    product,
  });
});

/**
 * POST /api/products
 * Allows an authenticated Store Manager to add a product strictly to their assigned store.
 */
router.post("/", verifyToken, requireRole("store_manager"), async (req, res) => {
  if (!req.user.storeId) {
    return res.status(400).json({
      success: false,
      message: "No store is assigned to your manager account.",
    });
  }

  const store = await Store.findById(req.user.storeId);
  if (!store || !store.isActive) {
    return res.status(403).json({
      success: false,
      message: "Your store is currently inactive.",
    });
  }

  const { name, description, category, unit, price, discountPrice, stock, image, storeName, isFeatured } =
    req.body;

  const parsedPrice = Number(price);
  const parsedDiscount =
    discountPrice === "" || discountPrice === null || discountPrice === undefined
      ? null
      : Number(discountPrice);
  const parsedStock = Number(stock);

  if (parsedDiscount !== null && (parsedDiscount <= 0 || parsedDiscount >= parsedPrice)) {
    return res.status(400).json({
      success: false,
      message: "Discounted price must be greater than 0 and less than the regular price.",
    });
  }

  // Allow manager to refine their store display name from the product form if provided
  if (storeName && storeName.trim() && storeName.trim() !== store.name) {
    store.name = storeName.trim();
    await store.save();
  }

  const product = await Product.create({
    name: name?.trim(),
    description: description?.trim(),
    category,
    unit: unit?.trim(),
    price: parsedPrice,
    discountPrice: parsedDiscount,
    stock: parsedStock,
    image: image?.trim(),
    storeId: store._id,
    storeName: store.name,
    isFeatured: Boolean(isFeatured),
  });

  return res.status(201).json({
    success: true,
    message: "Product added to your store successfully.",
    product,
  });
});

/**
 * PATCH /api/products/:id
 * Allows a Store Manager to update only products belonging to their assigned store.
 */
router.patch("/:id", verifyToken, requireRole("store_manager"), async (req, res) => {
  const product = await Product.findById(req.params.id);

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found.",
    });
  }

  // Enforce strict store ownership isolation
  if (String(product.storeId) !== String(req.user.storeId)) {
    return res.status(403).json({
      success: false,
      message: "You can only edit products belonging to your assigned store.",
    });
  }

  const updatableFields = ["name", "description", "category", "unit", "image", "isFeatured"];
  updatableFields.forEach((field) => {
    if (req.body[field] !== undefined) {
      product[field] = typeof req.body[field] === "string" ? req.body[field].trim() : req.body[field];
    }
  });

  if (req.body.price !== undefined) {
    product.price = Number(req.body.price);
  }

  if (req.body.discountPrice !== undefined) {
    const val = req.body.discountPrice;
    product.discountPrice = val === "" || val === null ? null : Number(val);
  }

  if (req.body.stock !== undefined) {
    product.stock = Math.max(0, Number(req.body.stock));
  }

  if (
    product.discountPrice !== null &&
    (product.discountPrice <= 0 || product.discountPrice >= product.price)
  ) {
    return res.status(400).json({
      success: false,
      message: "Discounted price must be greater than 0 and lower than regular price.",
    });
  }

  await product.save();

  return res.status(200).json({
    success: true,
    message: "Product updated successfully.",
    product,
  });
});

/**
 * DELETE /api/products/:id
 * Allows a Store Manager to remove a product from their assigned store.
 */
router.delete("/:id", verifyToken, requireRole("store_manager"), async (req, res) => {
  const product = await Product.findById(req.params.id);

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found.",
    });
  }

  if (String(product.storeId) !== String(req.user.storeId)) {
    return res.status(403).json({
      success: false,
      message: "You can only delete products belonging to your assigned store.",
    });
  }

  await product.deleteOne();

  return res.status(200).json({
    success: true,
    message: "Product deleted successfully.",
  });
});

module.exports = router;
