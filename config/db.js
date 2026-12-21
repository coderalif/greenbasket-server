const dns = require("dns");
const mongoose = require("mongoose");
const env = require("./env");

// Reuse cached connection across serverless invocations (e.g. Vercel) to prevent connection exhaustion
let cachedConnection = null;

/**
 * Connects to MongoDB Atlas using Mongoose and caches the active connection promise.
 * Falls back to public DNS resolvers (1.1.1.1, 8.8.8.8) if local Node c-ares SRV lookup fails.
 */
async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!env.mongoUri) {
    throw new Error("MONGODB_URI is not configured in environment variables.");
  }

  if (!cachedConnection) {
    const options = {
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 10,
    };

    cachedConnection = mongoose
      .connect(env.mongoUri, options)
      .catch(async (error) => {
        // Node.js on Windows sometimes refuses SRV queries via local c-ares DNS
        if (error?.syscall === "querySrv" && error?.code === "ECONNREFUSED") {
          dns.setServers(["1.1.1.1", "8.8.8.8"]);
          return mongoose.connect(env.mongoUri, options);
        }
        throw error;
      })
      .then((conn) => conn.connection)
      .catch((error) => {
        cachedConnection = null;
        throw error;
      });
  }

  return cachedConnection;
}

module.exports = connectDB;
