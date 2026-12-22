const dotenv = require("dotenv");

// Load environment variables from .env in local/non-serverless environments
dotenv.config();

// Centralized configuration object so every module reads validated env values from one place
const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: (process.env.NODE_ENV || "development").trim(),
  mongoUri: (process.env.MONGODB_URI || "").trim(),
  jwtSecret: (process.env.JWT_SECRET || "greenbasket_dev_fallback_secret_change_me").trim(),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || "7d").trim(),
  betterAuthSecret: (
    process.env.BETTER_AUTH_SECRET ||
    process.env.JWT_SECRET ||
    "greenbasket_better_auth_dev_secret_change_me"
  ).trim(),
  googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
  clientUrls: (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((url) => url.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  serverUrl: (process.env.SERVER_URL || "http://localhost:5000").trim().replace(/\/+$/, ""),
  firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || "").trim(),
  stripeSecretKey: (process.env.STRIPE_SECRET_KEY || "").trim(),
  sslcommerzStoreId: (process.env.SSLCOMMERZ_STORE_ID || "").trim(),
  sslcommerzStorePasswd: (process.env.SSLCOMMERZ_STORE_PASSWD || "").trim(),
  sslcommerzIsLive: (process.env.SSLCOMMERZ_IS_LIVE || "").trim() === "true",
  geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
};

module.exports = env;
