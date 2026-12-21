const crypto = require("crypto");

/**
 * Builds a URL-friendly unique slug from a store name.
 */
function createStoreSlug(name) {
  const base = String(name || "greenbasket-store")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  const suffix = crypto.randomBytes(3).toString("hex");
  return `${base || "store"}-${suffix}`;
}

/**
 * Generates a readable unique order number like GB-261222-A4F9.
 */
function generateOrderNumber() {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `GB-${yy}${mm}${dd}-${rand}`;
}

/**
 * Generates a unique transaction identifier for SSLCommerz and COD records.
 */
function generateTransactionId() {
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TXN-${Date.now()}-${rand}`;
}

module.exports = {
  createStoreSlug,
  generateOrderNumber,
  generateTransactionId,
};
