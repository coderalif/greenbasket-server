const mongoose = require("mongoose");
const env = require("./env");
const connectDB = require("./db");

let cachedAuth = null;
let cachedNodeHandler = null;
let cachedFromNodeHeaders = null;

/**
 * Lazily initializes and caches the BetterAuth instance backed by the active MongoDB connection.
 * Uses dynamic ESM imports because better-auth ships as native ES modules.
 */
async function getBetterAuth() {
  await connectDB();

  if (cachedAuth) {
    return cachedAuth;
  }

  const [{ betterAuth }, { mongodbAdapter }, { bearer }, { toNodeHandler, fromNodeHeaders }] =
    await Promise.all([
      import("better-auth"),
      import("better-auth/adapters/mongodb"),
      import("better-auth/plugins"),
      import("better-auth/node"),
    ]);

  const mongoClient = mongoose.connection.getClient();
  const db = mongoClient.db();

  const socialProviders = {};
  if (env.googleClientId && env.googleClientSecret) {
    socialProviders.google = {
      clientId: env.googleClientId,
      clientSecret: env.googleClientSecret,
    };
  }

  const primaryClientUrl = env.clientUrls[0] || "http://localhost:5173";

  cachedAuth = betterAuth({
    database: mongodbAdapter(db, {
      client: mongoClient,
      transaction: false,
    }),
    secret: env.betterAuthSecret,
    baseURL: env.serverUrl,
    basePath: "/api/auth",
    trustedOrigins: Array.from(
      new Set([...env.clientUrls, env.serverUrl, "http://localhost:5173"])
    ),
    onAPIError: {
      errorURL: `${primaryClientUrl}/login`,
    },
    emailAndPassword: {
      enabled: true,
    },
    socialProviders,
    plugins: [bearer()],
  });

  cachedNodeHandler = toNodeHandler;
  cachedFromNodeHeaders = fromNodeHeaders;

  return cachedAuth;
}

/**
 * Express middleware adapter forwarding BetterAuth protocol endpoints directly to toNodeHandler.
 */
async function handleBetterAuthRequest(req, res) {
  const auth = await getBetterAuth();
  return cachedNodeHandler(auth)(req, res);
}

/**
 * Converts Node IncomingMessage headers into Web Fetch Headers for BetterAuth server API calls.
 */
async function getBetterAuthSessionFromRequest(req) {
  const auth = await getBetterAuth();
  return auth.api.getSession({
    headers: cachedFromNodeHeaders(req.headers),
  });
}

module.exports = {
  getBetterAuth,
  handleBetterAuthRequest,
  getBetterAuthSessionFromRequest,
};
