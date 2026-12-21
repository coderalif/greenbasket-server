const mongoose = require("mongoose");

// User schema handles Customers, Store Managers, and Admins in a unified collection
const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters"],
      maxlength: [80, "Name cannot exceed 80 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    // Excluded by default from queries so password hashes never leak in API responses
    password: {
      type: String,
      select: false,
    },
    photoURL: {
      type: String,
      default: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240&q=80",
      trim: true,
    },
    role: {
      type: String,
      enum: ["customer", "store_manager", "admin"],
      default: "customer",
    },
    // Admin can deactivate a Store Manager account to suspend store operations
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    address: {
      type: String,
      default: "",
      trim: true,
    },
    // Links a Store Manager to the single grocery store they are allowed to manage
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      default: null,
    },
    authProvider: {
      type: String,
      enum: ["local", "google"],
      default: "local",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("User", userSchema);
