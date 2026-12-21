const mongoose = require("mongoose");
const env = require("./env");

// Reuse cached connection across serverless invocations (e.g. Vercel) to prevent connection exhaustion
let cachedConnection = null;

/**
 * Connects to MongoDB Atlas using Mongoose and caches the active connection promise.
 * Throws a clear error if MONGODB_URI is missing so misconfigurations fail loudly.
 */
async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!env.mongoUri) {
    throw new Error("MONGODB_URI is not configured in environment variables.");
  }

  if (!cachedConnection) {
    cachedConnection = mongoose
      .connect(env.mongoUri, {
        serverSelectionTimeoutMS: 10000,
        maxPoolSize: 10,
      })
      .then((conn) => {
        return conn.connection;
      })
      .catch((error) => {
        cachedConnection = null;
        throw error;
      });
  }

  return cachedConnection;
}

module.exports = connectDB;
