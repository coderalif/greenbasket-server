const express = require("express");
const mongoose = require("mongoose");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Transaction = require("../models/Transaction");
const { ORDER_STATUSES } = require("../models/Order");
const { verifyToken, requireRole } = require("../middleware/auth");

const router = express.Router();

// Protect all manager routes with JWT verification and strict store_manager role check
router.use(verifyToken, requireRole("store_manager"));

/**
 * GET /api/manager/analytics
 * Generates Store Manager dashboard statistics and chart datasets using MongoDB aggregation pipelines.
 */
router.get("/analytics", async (req, res) => {
  if (!req.user.storeId) {
    return res.status(400).json({
      success: false,
      message: "No store assigned to this manager account.",
    });
  }

  const storeObjectId = new mongoose.Types.ObjectId(req.user.storeId);

  const [productAgg, orderAgg, categoryBreakdown, orderStatusBreakdown, recentSales] =
    await Promise.all([
      Product.aggregate([
        { $match: { storeId: storeObjectId } },
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            availableProducts: { $sum: { $cond: [{ $gt: ["$stock", 0] }, 1, 0] } },
            lowStockProducts: {
              $sum: {
                $cond: [{ $and: [{ $gt: ["$stock", 0] }, { $lte: ["$stock", 5] }] }, 1, 0],
              },
            },
            outOfStockProducts: { $sum: { $cond: [{ $eq: ["$stock", 0] }, 1, 0] } },
          },
        },
      ]),
      Order.aggregate([
        { $match: { storeId: storeObjectId } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            pendingOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Pending"] }, 1, 0] } },
            completedOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, 1, 0] } },
            totalSales: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $ne: ["$orderStatus", "Cancelled"] },
                      {
                        $or: [
                          { $eq: ["$paymentStatus", "Paid"] },
                          { $eq: ["$orderStatus", "Delivered"] },
                        ],
                      },
                    ],
                  },
                  "$totalAmount",
                  0,
                ],
              },
            },
          },
        },
      ]),
      Product.aggregate([
        { $match: { storeId: storeObjectId } },
        {
          $group: {
            _id: "$category",
            products: { $sum: 1 },
            totalStock: { $sum: "$stock" },
          },
        },
        { $sort: { products: -1 } },
      ]),
      Order.aggregate([
        { $match: { storeId: storeObjectId } },
        {
          $group: {
            _id: "$orderStatus",
            count: { $sum: 1 },
          },
        },
      ]),
      Order.aggregate([
        {
          $match: {
            storeId: storeObjectId,
            orderStatus: { $ne: "Cancelled" },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            sales: { $sum: "$totalAmount" },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 10 },
      ]),
    ]);

  const productStats = productAgg[0] || {
    totalProducts: 0,
    availableProducts: 0,
    lowStockProducts: 0,
    outOfStockProducts: 0,
  };

  const orderStats = orderAgg[0] || {
    totalOrders: 0,
    pendingOrders: 0,
    completedOrders: 0,
    totalSales: 0,
  };

  return res.status(200).json({
    success: true,
    stats: {
      totalProducts: productStats.totalProducts,
      availableProducts: productStats.availableProducts,
      lowStockProducts: productStats.lowStockProducts,
      outOfStockProducts: productStats.outOfStockProducts,
      totalOrders: orderStats.totalOrders,
      pendingOrders: orderStats.pendingOrders,
      completedOrders: orderStats.completedOrders,
      totalSales: Number(orderStats.totalSales.toFixed(2)),
    },
    charts: {
      categoryBreakdown: categoryBreakdown.map((c) => ({
        category: c._id,
        products: c.products,
        totalStock: c.totalStock,
      })),
      orderStatusBreakdown: orderStatusBreakdown.map((o) => ({
        status: o._id,
        count: o.count,
      })),
      recentSales: recentSales.map((d) => ({
        date: d._id,
        sales: d.sales,
        orders: d.orders,
      })),
    },
  });
});

/**
 * GET /api/manager/products
 * Lists only products belonging to the logged-in Store Manager's assigned store.
 */
router.get("/products", async (req, res) => {
  const { search = "", category = "", page = "1", limit = "20" } = req.query;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));

  const query = { storeId: req.user.storeId };
  if (category && category !== "All") {
    query.category = category;
  }
  if (search && search.trim()) {
    const safePattern = new RegExp(
      search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    );
    query.$or = [{ name: safePattern }, { category: safePattern }];
  }

  const [products, totalItems] = await Promise.all([
    Product.find(query)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Product.countDocuments(query),
  ]);

  return res.status(200).json({
    success: true,
    products,
    pagination: {
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limitNum)),
      currentPage: pageNum,
      limit: limitNum,
    },
  });
});

/**
 * GET /api/manager/orders
 * Lists incoming orders scoped exclusively to the manager's assigned store.
 */
router.get("/orders", async (req, res) => {
  const { status = "", page = "1", limit = "20" } = req.query;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));

  const query = { storeId: req.user.storeId };
  if (status && status !== "All") {
    query.orderStatus = status;
  }

  const [orders, totalItems] = await Promise.all([
    Order.find(query)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Order.countDocuments(query),
  ]);

  return res.status(200).json({
    success: true,
    orders,
    pagination: {
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limitNum)),
      currentPage: pageNum,
      limit: limitNum,
    },
  });
});

/**
 * PATCH /api/manager/orders/:id/status
 * Updates order fulfillment status for an order belonging to the manager's store.
 */
router.patch("/orders/:id/status", async (req, res) => {
  const { orderStatus } = req.body;

  if (!ORDER_STATUSES.includes(orderStatus)) {
    return res.status(400).json({
      success: false,
      message: "Invalid order status value.",
    });
  }

  const order = await Order.findById(req.params.id);
  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Order not found.",
    });
  }

  if (String(order.storeId) !== String(req.user.storeId)) {
    return res.status(403).json({
      success: false,
      message: "You can only manage orders belonging to your assigned store.",
    });
  }

  const previousStatus = order.orderStatus;
  if (previousStatus === "Cancelled" && orderStatus !== "Cancelled") {
    return res.status(400).json({
      success: false,
      message: "Cancelled orders cannot be reopened.",
    });
  }

  order.orderStatus = orderStatus;

  // Restore inventory stock when an active order transitions to Cancelled
  if (orderStatus === "Cancelled" && previousStatus !== "Cancelled") {
    for (const item of order.items) {
      await Product.findByIdAndUpdate(item.productId, {
        $inc: { stock: item.quantity },
        $set: { isAvailable: true },
      });
    }
    if (order.paymentStatus === "Unpaid") {
      order.paymentStatus = "Cancelled";
    }
  }

  // Mark Cash on Delivery orders as Paid once successfully delivered
  if (orderStatus === "Delivered" && order.paymentMethod === "cod") {
    order.paymentStatus = "Paid";
  }

  await order.save();

  // Sync transaction status when COD orders in the batch are settled
  if (orderStatus === "Delivered" && order.paymentMethod === "cod") {
    const siblingOrders = await Order.find({ transactionId: order.transactionId });
    const allPaid = siblingOrders.every((o) => o.paymentStatus === "Paid");
    if (allPaid) {
      await Transaction.findOneAndUpdate(
        { transactionId: order.transactionId },
        { $set: { paymentStatus: "Paid", paidAt: new Date() } }
      );
    }
  }

  return res.status(200).json({
    success: true,
    message: `Order status updated to ${orderStatus}.`,
    order,
  });
});

module.exports = router;
