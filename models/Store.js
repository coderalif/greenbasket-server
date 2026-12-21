const mongoose = require("mongoose");

// Store schema represents a registered grocery store managed by a Store Manager
const storeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Store name is required"],
      trim: true,
      maxlength: [100, "Store name cannot exceed 100 characters"],
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      default: "Fresh daily groceries and essentials delivered to your doorstep.",
      trim: true,
    },
    logo: {
      type: String,
      default: "https://images.unsplash.com/photo-1542838132-92c53300491e?w=300&q=80",
      trim: true,
    },
    address: {
      type: String,
      default: "Dhaka, Bangladesh",
      trim: true,
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    // Each Store Manager owns one assigned store for strict tenant isolation
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Store", storeSchema);
