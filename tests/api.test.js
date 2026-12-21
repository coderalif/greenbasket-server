const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { signToken, verifyJwtToken, sanitizeUser } = require("../utils/jwt");
const { createStoreSlug, generateOrderNumber, generateTransactionId } = require("../utils/storeHelper");
const app = require("../index");

test("signToken and verifyJwtToken preserve user id, email, and role", () => {
  const fakeUser = {
    _id: new mongoose.Types.ObjectId(),
    email: "tester@greenbasket.com",
    role: "store_manager",
  };

  const token = signToken(fakeUser);
  assert.equal(typeof token, "string");

  const decoded = verifyJwtToken(token);
  assert.equal(decoded.id, fakeUser._id.toString());
  assert.equal(decoded.email, fakeUser.email);
  assert.equal(decoded.role, "store_manager");
});

test("sanitizeUser removes sensitive password field and attaches store info", () => {
  const rawUser = {
    _id: "user123",
    name: "Manager One",
    email: "m1@greenbasket.com",
    password: "$2b$10$hashedpassword",
    role: "store_manager",
    __v: 0,
  };
  const store = {
    _id: "store456",
    name: "GreenValley Organics",
    slug: "greenvalley-abc",
    address: "Banani, Dhaka",
    phone: "+8801700000000",
    logo: "https://example.com/logo.png",
    isActive: true,
  };

  const safe = sanitizeUser(rawUser, store);
  assert.equal(safe.password, undefined);
  assert.equal(safe.__v, undefined);
  assert.equal(safe.store.name, "GreenValley Organics");
});

test("storeHelper generates unique slugs, order numbers, and transaction IDs", () => {
  const slugA = createStoreSlug("Fresh Harbor Market");
  const slugB = createStoreSlug("Fresh Harbor Market");
  assert.match(slugA, /^fresh-harbor-market-[a-f0-9]{6}$/);
  assert.notEqual(slugA, slugB);

  const orderNo = generateOrderNumber();
  assert.match(orderNo, /^GB-\d{6}-[A-F0-9]{4}$/);

  const tranId = generateTransactionId();
  assert.match(tranId, /^TXN-\d+-[A-F0-9]{8}$/);
});

test("Express app exports a callable request handler", () => {
  assert.equal(typeof app, "function");
});
