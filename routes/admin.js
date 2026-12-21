const express = require("express");
const User = require("../models/User");
const Store = require("../models/Store");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Transaction = require("../models/Transaction");
const { verifyToken, requireRole } = require("../middleware/auth");

const router = express.Router();

// Protect all admin routes with JWT verification and strict admin role check
router.use(verifyToken, requireRole("admin"));

/**
 * GET /api/admin/analytics
 * Computes platform-wide Admin metrics and chart series using MongoDB aggregation pipelines.
 */
router.get("/analytics", async (_req, res) => {
  const [
    userCounts,
    totalStores,
    totalProducts,
    orderAgg,
    revenueAgg,
    ordersByStatus,
    productsByCategory,
    revenueByDate,
  ] = await Promise.all([
    User.aggregate([
      {
        $group: {
          _id: "$role",
          count: { $sum: 1 },
        },
      },
    ]),
    Store.countDocuments(),
    Product.countDocuments(),
    Order.aggregate([
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Pending"] }, 1, 0] } },
          deliveredOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, 1, 0] } },
        },
      },
    ]),
    Transaction.aggregate([
      { $match: { paymentStatus: "Paid" } },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: "$amount" },
        },
      },
    ]),
    Order.aggregate([
      {
        $group: {
          _id: "$orderStatus",
          count: { $sum: 1 },
        },
      },
    ]),
    Product.aggregate([
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Transaction.aggregate([
      { $match: { paymentStatus: "Paid" } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          revenue: { $sum: "$amount" },
          transactions: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 10 },
    ]),
  ]);

  const roleMap = new Map(userCounts.map((u) => [u._id, u.count]));
  const orderStats = orderAgg[0] || { totalOrders: 0, pendingOrders: 0, deliveredOrders: 0 };
  const totalRevenue = revenueAgg[0]?.totalRevenue || 0;

  return res.status(200).json({
    success: true,
    stats: {
      totalCustomers: roleMap.get("customer") || 0,
      totalStoreManagers: roleMap.get("store_manager") || 0,
      totalStores,
      totalProducts,
      totalOrders: orderStats.totalOrders,
      pendingOrders: orderStats.pendingOrders,
      deliveredOrders: orderStats.deliveredOrders,
      totalRevenue: Number(totalRevenue.toFixed(2)),
    },
    charts: {
      ordersByStatus: ordersByStatus.map((item) => ({
        status: item._id,
        count: item.count,
      })),
      productsByCategory: productsByCategory.map((item) => ({
        category: item._id,
        count: item.count,
      })),
      revenueByDate: revenueByDate.map((item) => ({
        date: item._id,
        revenue: item.revenue,
        transactions: item.transactions,
      })),
    },
  });
});

/**
 * GET /api/admin/managers
 * Returns all registered Store Managers along with their store details and product counts.
 */
router.get("/managers", async (_req, res) => {
  const managers = await User.aggregate([
    { $match: { role: "store_manager" } },
    {
      $lookup: {
        from: "stores",
        localField: "storeId",
        foreignField: "_id",
        as: "store",
      },
    },
    { $unwind: { path: "$store", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "products",
        localField: "storeId",
        foreignField: "storeId",
        as: "products",
      },
    },
    {
      $lookup: {
        from: "orders",
        localField: "storeId",
        foreignField: "storeId",
        as: "orders",
      },
    },
    {
      $project: {
        password: 0,
        __v: 0,
      },
    },
    {
      $addFields: {
        productCount: { $size: "$products" },
        orderCount: { $size: "$orders" },
      },
    },
    {
      $project: {
        products: 0,
        orders: 0,
      },
    },
    { $sort: { createdAt: -1 } },
  ]);

  return res.status(200).json({
    success: true,
    managers,
  });
});

/**
 * PATCH /api/admin/managers/:id/status
 * Activates or deactivates a Store Manager account and syncs their store active state.
 */
router.patch("/managers/:id/status", async (req, res) => {
  const { status } = req.body;
  if (!["active", "inactive"].includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Status must be either 'active' or 'inactive'.",
    });
  }

  const manager = await User.findOne({ _id: req.params.id, role: "store_manager" });
  if (!manager) {
    return res.status(404).json({
      success: false,
      message: "Store Manager not found.",
    });
  }

  manager.status = status;
  await manager.save();

  if (manager.storeId) {
    await Store.findByIdAndUpdate(manager.storeId, {
      $set: { isActive: status === "active" },
    });
  }

  return res.status(200).json({
    success: true,
    message: `Store Manager account ${status === "active" ? "activated" : "deactivated"}.`,
    manager: {
      _id: manager._id,
      name: manager.name,
      email: manager.email,
      status: manager.status,
    },
  });
});

/**
 * GET /api/admin/transactions
 * Lists all payment transactions with optional status filter, search, and pagination.
 */
router.get("/transactions", async (req, res) => {
  const { status = "", search = "", page = "1", limit = "20" } = req.query;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));

  const query = {};
  if (status && status !== "All") {
    query.paymentStatus = status;
  }

  if (search && search.trim()) {
    const safePattern = new RegExp(
      search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    );
    query.$or = [
      { transactionId: safePattern },
      { customerName: safePattern },
      { customerEmail: safePattern },
      { orderNumbers: safePattern },
    ];
  }

  const [transactions, totalItems] = await Promise.all([
    Transaction.find(query)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Transaction.countDocuments(query),
  ]);

  return res.status(200).json({
    success: true,
    transactions,
    pagination: {
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limitNum)),
      currentPage: pageNum,
      limit: limitNum,
    },
  });
});

module.exports = router;
