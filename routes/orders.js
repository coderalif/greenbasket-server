const express = require("express");
const axios = require("axios");
const mongoose = require("mongoose");
const crypto = require("crypto");
const Stripe = require("stripe");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Transaction = require("../models/Transaction");
const env = require("../config/env");
const { verifyToken } = require("../middleware/auth");
const { generateOrderNumber, generateTransactionId } = require("../utils/storeHelper");

const router = express.Router();

// Free delivery threshold in BDT to keep pricing consistent between backend checkout and UI summary
const FREE_DELIVERY_THRESHOLD = 1000;
const STANDARD_DELIVERY_FEE = 60;

// Deducts product stock atomically and sets isAvailable to false when stock reaches zero
async function deductOrderStock(orders) {
  for (const order of orders) {
    for (const item of order.items) {
      const updated = await Product.findOneAndUpdate(
        { _id: item.productId, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
      );
      if (updated && updated.stock <= 0) {
        updated.isAvailable = false;
        await updated.save();
      }
    }
  }
}

// Restores product stock when an order is cancelled after stock deduction
async function restoreOrderStock(order) {
  for (const item of order.items) {
    await Product.findByIdAndUpdate(item.productId, {
      $inc: { stock: item.quantity },
      $set: { isAvailable: true },
    });
  }
}

function getPrimaryClientUrl() {
  return env.clientUrls[0] || "http://localhost:5173";
}

/**
 * POST /api/orders/checkout
 * Validates live inventory, computes totals on the server, splits multi-store carts into
 * store-scoped orders, and initiates either Cash on Delivery or SSLCommerz payment.
 */
router.post("/checkout", verifyToken, async (req, res) => {
  const { items, deliveryInfo, paymentMethod } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Your cart is empty. Add products before checking out.",
    });
  }

  if (
    !deliveryInfo?.customerName?.trim() ||
    !deliveryInfo?.contactNumber?.trim() ||
    !deliveryInfo?.deliveryAddress?.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Customer name, contact number, and delivery address are required.",
    });
  }

  if (!["cod", "stripe", "sslcommerz"].includes(paymentMethod)) {
    return res.status(400).json({
      success: false,
      message: "Please select a valid payment method (Stripe, SSLCommerz, or Cash on Delivery).",
    });
  }

  if (paymentMethod === "stripe" && !env.stripeSecretKey) {
    return res.status(503).json({
      success: false,
      message: "Stripe secret key is not configured on the server.",
    });
  }

  if (
    paymentMethod === "sslcommerz" &&
    (!env.sslcommerzStoreId || !env.sslcommerzStorePasswd)
  ) {
    return res.status(503).json({
      success: false,
      message:
        "SSLCommerz credentials are not configured on the server. Use Cash on Delivery or configure SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWD.",
    });
  }

  const productIds = items.map((item) => item.productId);
  const dbProducts = await Product.find({ _id: { $in: productIds } });
  const productMap = new Map(dbProducts.map((p) => [String(p._id), p]));

  // Group validated cart items by storeId so each Store Manager sees only their store's order
  const storeGroups = new Map();
  let grandSubtotal = 0;

  for (const cartItem of items) {
    const qty = Math.max(1, parseInt(cartItem.quantity, 10) || 1);
    const product = productMap.get(String(cartItem.productId));

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "One or more products in your cart are no longer available.",
      });
    }

    if (product.stock < qty) {
      return res.status(400).json({
        success: false,
        message: `Insufficient stock for "${product.name}". Only ${product.stock} left.`,
      });
    }

    const effectivePrice =
      product.discountPrice && product.discountPrice < product.price
        ? product.discountPrice
        : product.price;
    const lineTotal = Number((effectivePrice * qty).toFixed(2));
    const itemDiscount = Number(((product.price - effectivePrice) * qty).toFixed(2));

    grandSubtotal += lineTotal;

    const storeKey = String(product.storeId);
    if (!storeGroups.has(storeKey)) {
      storeGroups.set(storeKey, {
        storeId: product.storeId,
        storeName: product.storeName,
        items: [],
        subtotal: 0,
        discountAmount: 0,
      });
    }

    const group = storeGroups.get(storeKey);
    group.items.push({
      productId: product._id,
      name: product.name,
      image: product.image,
      unit: product.unit,
      price: product.price,
      discountPrice: product.discountPrice,
      effectivePrice,
      quantity: qty,
      lineTotal,
    });
    group.subtotal = Number((group.subtotal + lineTotal).toFixed(2));
    group.discountAmount = Number((group.discountAmount + itemDiscount).toFixed(2));
  }

  const grandDeliveryCharge = grandSubtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
  const grandTotal = Number((grandSubtotal + grandDeliveryCharge).toFixed(2));

  const transactionId = generateTransactionId();
  const checkoutBatchId = `BATCH-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  // Build one Order document per store; attach the shared delivery fee once on the first order
  const orderPayloads = [];
  let index = 0;
  for (const group of storeGroups.values()) {
    const storeDelivery = index === 0 ? grandDeliveryCharge : 0;
    const storeTotal = Number((group.subtotal + storeDelivery).toFixed(2));
    orderPayloads.push({
      orderNumber: generateOrderNumber(),
      checkoutBatchId,
      customerId: req.user._id,
      customerName: req.user.name,
      customerEmail: req.user.email,
      storeId: group.storeId,
      storeName: group.storeName,
      items: group.items,
      subtotal: group.subtotal,
      discountAmount: group.discountAmount,
      deliveryCharge: storeDelivery,
      totalAmount: storeTotal,
      deliveryInfo: {
        customerName: deliveryInfo.customerName.trim(),
        contactNumber: deliveryInfo.contactNumber.trim(),
        deliveryAddress: deliveryInfo.deliveryAddress.trim(),
      },
      paymentMethod,
      paymentStatus: "Unpaid",
      orderStatus: "Pending",
      transactionId,
    });
    index += 1;
  }

  const createdOrders = await Order.insertMany(orderPayloads);
  const transaction = await Transaction.create({
    transactionId,
    orderIds: createdOrders.map((o) => o._id),
    orderNumbers: createdOrders.map((o) => o.orderNumber),
    customerId: req.user._id,
    customerName: deliveryInfo.customerName.trim(),
    customerEmail: req.user.email,
    amount: grandTotal,
    currency: "BDT",
    paymentMethod,
    paymentStatus: "Unpaid",
  });

  // Cash on Delivery completes immediately without leaving the platform
  if (paymentMethod === "cod") {
    await deductOrderStock(createdOrders);
    return res.status(201).json({
      success: true,
      message: "Order placed successfully with Cash on Delivery.",
      paymentMethod: "cod",
      transactionId: transaction.transactionId,
      orders: createdOrders,
    });
  }

  // Initialize Stripe Checkout Session (works globally across Vercel and localhost)
  if (paymentMethod === "stripe") {
    try {
      const stripe = new Stripe(env.stripeSecretKey);
      const lineItems = createdOrders.flatMap((order) => {
        const itemEntries = order.items.map((item) => ({
          price_data: {
            currency: "bdt",
            product_data: {
              name: `${item.name} (${item.unit})`,
              images: item.image?.startsWith("http") ? [item.image] : undefined,
            },
            unit_amount: Math.round(item.effectivePrice * 100),
          },
          quantity: item.quantity,
        }));

        if (order.deliveryCharge > 0) {
          itemEntries.push({
            price_data: {
              currency: "bdt",
              product_data: { name: "GreenBasket Home Delivery Fee" },
              unit_amount: Math.round(order.deliveryCharge * 100),
            },
            quantity: 1,
          });
        }

        return itemEntries;
      });

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: req.user.email,
        line_items: lineItems,
        metadata: {
          transactionId,
          customerId: String(req.user._id),
        },
        success_url: `${env.serverUrl}/api/orders/stripe/success?session_id={CHECKOUT_SESSION_ID}&tranId=${encodeURIComponent(
          transactionId
        )}`,
        cancel_url: `${env.serverUrl}/api/orders/payment/cancel/${encodeURIComponent(transactionId)}`,
      });

      return res.status(200).json({
        success: true,
        paymentMethod: "stripe",
        transactionId,
        GatewayPageURL: session.url,
      });
    } catch (error) {
      await Order.deleteMany({ _id: { $in: createdOrders.map((o) => o._id) } });
      await Transaction.deleteOne({ _id: transaction._id });

      return res.status(502).json({
        success: false,
        message: error?.message || "Unable to initialize Stripe payment session.",
      });
    }
  }

  // Initialize SSLCommerz payment session
  const sslBaseUrl = env.sslcommerzIsLive
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";

  const payload = new URLSearchParams({
    store_id: env.sslcommerzStoreId,
    store_passwd: env.sslcommerzStorePasswd,
    total_amount: String(grandTotal),
    currency: "BDT",
    tran_id: transactionId,
    success_url: `${env.serverUrl}/api/orders/payment/success/${transactionId}`,
    fail_url: `${env.serverUrl}/api/orders/payment/fail/${transactionId}`,
    cancel_url: `${env.serverUrl}/api/orders/payment/cancel/${transactionId}`,
    ipn_url: `${env.serverUrl}/api/orders/payment/ipn`,
    shipping_method: "Courier",
    product_name: createdOrders.map((o) => o.orderNumber).join(", "),
    product_category: "Groceries",
    product_profile: "physical-goods",
    cus_name: deliveryInfo.customerName.trim(),
    cus_email: req.user.email,
    cus_add1: deliveryInfo.deliveryAddress.trim(),
    cus_city: "Dhaka",
    cus_postcode: "1200",
    cus_country: "Bangladesh",
    cus_phone: deliveryInfo.contactNumber.trim(),
    ship_name: deliveryInfo.customerName.trim(),
    ship_add1: deliveryInfo.deliveryAddress.trim(),
    ship_city: "Dhaka",
    ship_postcode: "1200",
    ship_country: "Bangladesh",
  });

  try {
    const sslResponse = await axios.post(`${sslBaseUrl}/gwprocess/v4/api.php`, payload.toString(), {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "GreenBasket/1.0",
      },
      timeout: 9000,
    });

    if (sslResponse.data?.status === "SUCCESS" && sslResponse.data?.GatewayPageURL) {
      return res.status(200).json({
        success: true,
        paymentMethod: "sslcommerz",
        transactionId,
        GatewayPageURL: sslResponse.data.GatewayPageURL,
      });
    }

    // Clean up failed initialization records so orphan unpaid orders don't linger
    await Order.deleteMany({ _id: { $in: createdOrders.map((o) => o._id) } });
    await Transaction.deleteOne({ _id: transaction._id });

    return res.status(502).json({
      success: false,
      message: sslResponse.data?.failedreason || "Failed to initialize SSLCommerz payment session.",
    });
  } catch (error) {
    await Order.deleteMany({ _id: { $in: createdOrders.map((o) => o._id) } });
    await Transaction.deleteOne({ _id: transaction._id });

    const reason = error?.response?.status
      ? `Gateway HTTP ${error.response.status}`
      : error?.code || error?.message || "Connection error";

    return res.status(502).json({
      success: false,
      message: `Unable to reach SSLCommerz gateway (${reason}). Please try again or use Cash on Delivery.`,
    });
  }
});

// Marks a transaction and its linked orders as Paid idempotently while deducting stock once
async function markTransactionPaid(transaction, gatewayData = {}) {
  if (transaction.paymentStatus !== "Paid") {
    const orders = await Order.find({ transactionId: transaction.transactionId });
    await deductOrderStock(orders);

    transaction.paymentStatus = "Paid";
    transaction.paidAt = new Date();
    transaction.gatewayData = gatewayData;
    await transaction.save();

    await Order.updateMany(
      { transactionId: transaction.transactionId },
      { $set: { paymentStatus: "Paid", orderStatus: "Confirmed" } }
    );
  }
}

// Verifies Stripe Checkout Session completion and settles the transaction before redirecting
router.get("/stripe/success", async (req, res) => {
  const { session_id: sessionId, tranId } = req.query;
  const clientUrl = getPrimaryClientUrl();

  if (!sessionId || !tranId || !env.stripeSecretKey) {
    return res.redirect(
      303,
      `${clientUrl}/payment/fail?tranId=${encodeURIComponent(tranId || "")}`
    );
  }

  try {
    const stripe = new Stripe(env.stripeSecretKey);
    const session = await stripe.checkout.sessions.retrieve(String(sessionId));
    const transaction = await Transaction.findOne({ transactionId: String(tranId) });

    if (!transaction || session.payment_status !== "paid") {
      return res.redirect(
        303,
        `${clientUrl}/payment/fail?tranId=${encodeURIComponent(String(tranId))}`
      );
    }

    await markTransactionPaid(transaction, {
      gateway: "stripe",
      sessionId: session.id,
      paymentIntent: session.payment_intent,
      amountTotal: session.amount_total,
    });

    return res.redirect(
      303,
      `${clientUrl}/payment/success?tranId=${encodeURIComponent(String(tranId))}`
    );
  } catch (_error) {
    return res.redirect(
      303,
      `${clientUrl}/payment/fail?tranId=${encodeURIComponent(String(tranId))}`
    );
  }
});

// Shared handler for SSLCommerz success callback (supports both POST from gateway and GET fallback)
async function handlePaymentSuccess(req, res) {
  const { tranId } = req.params;
  const valId = req.body?.val_id || req.query?.val_id;
  const clientUrl = getPrimaryClientUrl();

  const transaction = await Transaction.findOne({ transactionId: tranId });
  if (!transaction) {
    return res.redirect(303, `${clientUrl}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
  }

  // Validate against SSLCommerz validation API when val_id is provided
  if (valId && env.sslcommerzStoreId && env.sslcommerzStorePasswd) {
    try {
      const sslBaseUrl = env.sslcommerzIsLive
        ? "https://securepay.sslcommerz.com"
        : "https://sandbox.sslcommerz.com";

      const validateRes = await axios.get(`${sslBaseUrl}/validator/api/validationserverAPI.php`, {
        params: {
          val_id: valId,
          store_id: env.sslcommerzStoreId,
          store_passwd: env.sslcommerzStorePasswd,
          format: "json",
        },
        timeout: 10000,
      });

      if (!["VALID", "VALIDATED"].includes(validateRes.data?.status)) {
        return res.redirect(303, `${clientUrl}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
      }
    } catch (_err) {
      // Proceed with transaction check only if gateway validation lookup timed out
    }
  }

  await markTransactionPaid(transaction, req.body || req.query || {});

  return res.redirect(303, `${clientUrl}/payment/success?tranId=${encodeURIComponent(tranId)}`);
}

// Shared handler for SSLCommerz failure callback
async function handlePaymentFail(req, res) {
  const { tranId } = req.params;
  const clientUrl = getPrimaryClientUrl();

  await Transaction.findOneAndUpdate(
    { transactionId: tranId, paymentStatus: { $ne: "Paid" } },
    { $set: { paymentStatus: "Failed", gatewayData: req.body || req.query || {} } }
  );
  await Order.updateMany(
    { transactionId: tranId, paymentStatus: { $ne: "Paid" } },
    { $set: { paymentStatus: "Failed" } }
  );

  return res.redirect(303, `${clientUrl}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
}

// Shared handler for SSLCommerz cancel callback
async function handlePaymentCancel(req, res) {
  const { tranId } = req.params;
  const clientUrl = getPrimaryClientUrl();

  await Transaction.findOneAndUpdate(
    { transactionId: tranId, paymentStatus: { $ne: "Paid" } },
    { $set: { paymentStatus: "Cancelled", gatewayData: req.body || req.query || {} } }
  );
  await Order.updateMany(
    { transactionId: tranId, paymentStatus: { $ne: "Paid" } },
    { $set: { paymentStatus: "Cancelled", orderStatus: "Cancelled" } }
  );

  return res.redirect(303, `${clientUrl}/payment/cancel?tranId=${encodeURIComponent(tranId)}`);
}

router.post("/payment/success/:tranId", handlePaymentSuccess);
router.get("/payment/success/:tranId", handlePaymentSuccess);
router.post("/payment/fail/:tranId", handlePaymentFail);
router.get("/payment/fail/:tranId", handlePaymentFail);
router.post("/payment/cancel/:tranId", handlePaymentCancel);
router.get("/payment/cancel/:tranId", handlePaymentCancel);

router.post("/payment/ipn", async (req, res) => {
  return res.status(200).json({ received: true });
});

/**
 * GET /api/orders/verify-transaction/:tranId
 * Returns verified transaction and order details for payment result pages.
 */
router.get("/verify-transaction/:tranId", verifyToken, async (req, res) => {
  const transaction = await Transaction.findOne({ transactionId: req.params.tranId }).lean();
  if (!transaction) {
    return res.status(404).json({
      success: false,
      message: "Transaction record not found.",
    });
  }

  if (
    String(transaction.customerId) !== String(req.user._id) &&
    req.user.role !== "admin"
  ) {
    return res.status(403).json({
      success: false,
      message: "Access denied to this transaction record.",
    });
  }

  const orders = await Order.find({ transactionId: req.params.tranId }).lean();

  return res.status(200).json({
    success: true,
    transaction,
    orders,
  });
});

/**
 * GET /api/orders/my-orders
 * Lists all orders placed by the logged-in customer.
 */
router.get("/my-orders", verifyToken, async (req, res) => {
  const orders = await Order.find({ customerId: req.user._id }).sort({ createdAt: -1 }).lean();

  return res.status(200).json({
    success: true,
    orders,
  });
});

/**
 * PATCH /api/orders/:id/cancel
 * Allows a customer to cancel their own Pending order and restores inventory stock.
 */
router.patch("/:id/cancel", verifyToken, async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    return res.status(404).json({
      success: false,
      message: "Order not found.",
    });
  }

  if (String(order.customerId) !== String(req.user._id)) {
    return res.status(403).json({
      success: false,
      message: "You can only cancel your own orders.",
    });
  }

  if (!["Pending", "Confirmed"].includes(order.orderStatus)) {
    return res.status(400).json({
      success: false,
      message: `Orders in "${order.orderStatus}" status can no longer be cancelled.`,
    });
  }

  // Stock was deducted if order used COD or was already Paid via SSLCommerz
  const stockWasDeducted = order.paymentMethod === "cod" || order.paymentStatus === "Paid";
  if (stockWasDeducted) {
    await restoreOrderStock(order);
  }

  order.orderStatus = "Cancelled";
  if (order.paymentStatus === "Unpaid") {
    order.paymentStatus = "Cancelled";
  }
  await order.save();

  return res.status(200).json({
    success: true,
    message: "Order cancelled successfully.",
    order,
  });
});

/**
 * GET /api/orders/customer-analytics
 * Computes Customer dashboard overview stats and recent order summary via MongoDB aggregation.
 */
router.get("/customer-analytics", verifyToken, async (req, res) => {
  const customerObjectId = new mongoose.Types.ObjectId(req.user._id);

  const [summaryAgg, statusBreakdown, recentOrders] = await Promise.all([
    Order.aggregate([
      { $match: { customerId: customerObjectId } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Pending"] }, 1, 0] } },
          completedOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Delivered"] }, 1, 0] } },
          cancelledOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "Cancelled"] }, 1, 0] } },
          totalSpent: {
            $sum: {
              $cond: [{ $ne: ["$orderStatus", "Cancelled"] }, "$totalAmount", 0],
            },
          },
        },
      },
    ]),
    Order.aggregate([
      { $match: { customerId: customerObjectId } },
      {
        $group: {
          _id: "$orderStatus",
          count: { $sum: 1 },
        },
      },
    ]),
    Order.find({ customerId: req.user._id }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);

  const stats = summaryAgg[0] || {
    totalOrders: 0,
    pendingOrders: 0,
    completedOrders: 0,
    cancelledOrders: 0,
    totalSpent: 0,
  };

  return res.status(200).json({
    success: true,
    stats: {
      totalOrders: stats.totalOrders,
      pendingOrders: stats.pendingOrders,
      completedOrders: stats.completedOrders,
      cancelledOrders: stats.cancelledOrders,
      totalSpent: Number(stats.totalSpent.toFixed(2)),
    },
    recentOrders,
    charts: {
      statusBreakdown: statusBreakdown.map((s) => ({
        status: s._id,
        count: s.count,
      })),
    },
  });
});

module.exports = router;
