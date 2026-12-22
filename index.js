const express = require("express");
const cors = require("cors");
const env = require("./config/env");
const connectDB = require("./config/db");
const { handleBetterAuthRequest } = require("./config/betterAuth");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");

const authRoutes = require("./routes/auth");
const productRoutes = require("./routes/products");
const managerRoutes = require("./routes/manager");
const adminRoutes = require("./routes/admin");
const orderRoutes = require("./routes/orders");
const aiRoutes = require("./routes/ai");

const app = express();

// Configure CORS for both local development and deployed frontend origins
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow server-to-server requests (like SSLCommerz callbacks) and configured origins
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/+$/, "");
      if (env.clientUrls.includes(normalizedOrigin) || env.nodeEnv === "development") {
        return callback(null, true);
      }
      const corsError = new Error(`CORS policy: origin ${origin} is not allowed.`);
      corsError.statusCode = 403;
      return callback(corsError);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Mount BetterAuth protocol routes before express.json() so raw request streams remain intact
const BETTER_AUTH_PREFIXES = [
  "/api/auth/sign-in",
  "/api/auth/callback",
  "/api/auth/get-session",
  "/api/auth/sign-out",
  "/api/auth/sign-up",
  "/api/auth/ok",
  "/api/auth/error",
];

app.use((req, res, next) => {
  if (BETTER_AUTH_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return handleBetterAuthRequest(req, res).catch(next);
  }
  return next();
});

// Parse JSON payloads and URL-encoded gateway callback forms (SSLCommerz sends form-urlencoded POSTs)
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

// Root health check works even before database requests
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    service: "GreenBasket Smart Grocery API",
    status: "running",
  });
});

app.get("/api/health", async (_req, res, next) => {
  try {
    await connectDB();
    res.status(200).json({
      success: true,
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

// Ensure MongoDB connection is ready before executing any /api route (serverless-safe)
app.use("/api", async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/ai", aiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

// Start standalone HTTP server when executed directly; Vercel imports the exported app
if (require.main === module) {
  connectDB()
    .then(() => {
      app.listen(env.port, () => {
        console.log(`GreenBasket server listening on port ${env.port}`);
      });
    })
    .catch((err) => {
      console.error("Failed to connect to MongoDB on startup:", err.message);
      process.exit(1);
    });
}

module.exports = app;
