const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Store = require("../models/Store");
const Product = require("../models/Product");
const { verifyToken } = require("../middleware/auth");
const { signToken, sanitizeUser } = require("../utils/jwt");
const { verifyFirebaseIdToken } = require("../utils/firebaseVerify");
const { createStoreSlug } = require("../utils/storeHelper");

const router = express.Router();

// Password validation helper matching frontend and assignment security rules
function isValidPassword(password) {
  if (typeof password !== "string" || password.length < 6) return false;
  return /[A-Z]/.test(password) && /[a-z]/.test(password);
}

/**
 * POST /api/auth/register
 * Registers a Normal User (customer) or Store Manager and provisions a store for managers.
 */
router.post("/register", async (req, res) => {
  const { name, email, password, photoURL, role, storeName } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({
      success: false,
      message: "Name, email, and password are required.",
    });
  }

  if (!isValidPassword(password)) {
    return res.status(400).json({
      success: false,
      message:
        "Password must be at least 6 characters and include both uppercase and lowercase letters.",
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    return res.status(409).json({
      success: false,
      message: "An account with this email already exists.",
    });
  }

  // Prevent privilege escalation by restricting public registration to customer or store_manager
  const safeRole = role === "store_manager" ? "store_manager" : "customer";
  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password: hashedPassword,
    photoURL:
      photoURL && photoURL.trim()
        ? photoURL.trim()
        : "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240&q=80",
    role: safeRole,
    authProvider: "local",
  });

  let storeDoc = null;
  if (safeRole === "store_manager") {
    const resolvedStoreName =
      storeName && storeName.trim() ? storeName.trim() : `${user.name}'s Fresh Market`;

    storeDoc = await Store.create({
      name: resolvedStoreName,
      slug: createStoreSlug(resolvedStoreName),
      managerId: user._id,
    });

    user.storeId = storeDoc._id;
    await user.save();
  }

  return res.status(201).json({
    success: true,
    message: "Registration successful. Please log in to continue.",
    user: sanitizeUser(user, storeDoc),
  });
});

/**
 * POST /api/auth/login
 * Authenticates email/password credentials and issues a Custom JWT token.
 */
router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: "Email and password are required.",
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select("+password");

  if (!user || !user.password) {
    return res.status(401).json({
      success: false,
      message: "Invalid email or password.",
    });
  }

  const isPasswordMatch = await bcrypt.compare(password, user.password);
  if (!isPasswordMatch) {
    return res.status(401).json({
      success: false,
      message: "Invalid email or password.",
    });
  }

  if (user.status === "inactive") {
    return res.status(403).json({
      success: false,
      message: "Your account has been deactivated. Contact support for assistance.",
    });
  }

  const storeDoc = user.storeId ? await Store.findById(user.storeId) : null;
  const token = signToken(user);

  return res.status(200).json({
    success: true,
    message: "Login successful.",
    token,
    user: sanitizeUser(user, storeDoc),
  });
});

/**
 * POST /api/auth/google
 * Verifies a Firebase Google Sign-In ID token and issues our Custom JWT session.
 */
router.post("/google", async (req, res) => {
  const { idToken, role } = req.body;

  if (!idToken) {
    return res.status(400).json({
      success: false,
      message: "Google ID token is required.",
    });
  }

  let verifiedPayload;
  try {
    verifiedPayload = await verifyFirebaseIdToken(idToken);
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: error.message || "Google authentication verification failed.",
    });
  }

  const normalizedEmail = verifiedPayload.email.toLowerCase();
  let user = await User.findOne({ email: normalizedEmail });
  let storeDoc = null;

  if (!user) {
    const safeRole = role === "store_manager" ? "store_manager" : "customer";
    user = await User.create({
      name: verifiedPayload.name || normalizedEmail.split("@")[0],
      email: normalizedEmail,
      photoURL:
        verifiedPayload.picture ||
        "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240&q=80",
      role: safeRole,
      authProvider: "google",
    });

    if (safeRole === "store_manager") {
      const storeName = `${user.name}'s Fresh Market`;
      storeDoc = await Store.create({
        name: storeName,
        slug: createStoreSlug(storeName),
        managerId: user._id,
      });
      user.storeId = storeDoc._id;
      await user.save();
    }
  } else {
    if (user.status === "inactive") {
      return res.status(403).json({
        success: false,
        message: "Your account has been deactivated. Contact support for assistance.",
      });
    }
    storeDoc = user.storeId ? await Store.findById(user.storeId) : null;
  }

  const token = signToken(user);

  return res.status(200).json({
    success: true,
    message: "Google login successful.",
    token,
    user: sanitizeUser(user, storeDoc),
  });
});

/**
 * POST /api/auth/forgot-password
 * Provides safe password reset acknowledgement without exposing account existence.
 */
router.post("/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email || !String(email).includes("@")) {
    return res.status(400).json({
      success: false,
      message: "Please provide a valid email address.",
    });
  }

  return res.status(200).json({
    success: true,
    message:
      "If an account exists with this email, password reset instructions have been processed.",
  });
});

/**
 * GET /api/auth/me
 * Restores authenticated session on browser reload without redirecting to login.
 */
router.get("/me", verifyToken, async (req, res) => {
  const storeDoc = req.user.storeId ? await Store.findById(req.user.storeId) : null;

  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user, storeDoc),
  });
});

/**
 * PATCH /api/auth/profile
 * Updates logged-in user's profile details (and store info for Store Managers).
 */
router.patch("/profile", verifyToken, async (req, res) => {
  const { name, photoURL, phone, address, storeName, storeAddress, storePhone, storeDescription } =
    req.body;

  if (name && name.trim()) req.user.name = name.trim();
  if (photoURL && photoURL.trim()) req.user.photoURL = photoURL.trim();
  if (phone !== undefined) req.user.phone = String(phone).trim();
  if (address !== undefined) req.user.address = String(address).trim();

  await req.user.save();

  let storeDoc = null;
  if (req.user.role === "store_manager" && req.user.storeId) {
    storeDoc = await Store.findById(req.user.storeId);
    if (storeDoc) {
      let nameChanged = false;
      if (storeName && storeName.trim() && storeName.trim() !== storeDoc.name) {
        storeDoc.name = storeName.trim();
        nameChanged = true;
      }
      if (storeAddress !== undefined) storeDoc.address = String(storeAddress).trim();
      if (storePhone !== undefined) storeDoc.phone = String(storePhone).trim();
      if (storeDescription !== undefined) storeDoc.description = String(storeDescription).trim();

      await storeDoc.save();

      // Keep denormalized storeName updated on all products belonging to this store
      if (nameChanged) {
        await Product.updateMany({ storeId: storeDoc._id }, { $set: { storeName: storeDoc.name } });
      }
    }
  }

  return res.status(200).json({
    success: true,
    message: "Profile updated successfully.",
    user: sanitizeUser(req.user, storeDoc),
  });
});

module.exports = router;
