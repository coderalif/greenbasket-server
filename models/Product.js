const mongoose = require("mongoose");

// Allowed grocery categories used across filters, product forms, and AI recommendations
const GROCERY_CATEGORIES = [
  "Fresh Vegetables",
  "Fresh Fruits",
  "Dairy & Eggs",
  "Meat & Fish",
  "Bakery & Bread",
  "Grains & Rice",
  "Beverages",
  "Snacks & Pantry",
  "Organic & Herbs",
];

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
      maxlength: [120, "Product name cannot exceed 120 characters"],
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      maxlength: [1500, "Description cannot exceed 1500 characters"],
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      enum: GROCERY_CATEGORIES,
    },
    // Measurement unit shown on cards and details page (e.g., "1 kg", "500 g", "1 L")
    unit: {
      type: String,
      required: [true, "Product unit is required"],
      trim: true,
    },
    price: {
      type: Number,
      required: [true, "Regular price is required"],
      min: [1, "Price must be greater than 0"],
    },
    // Optional promotional price; null or undefined means no active discount
    discountPrice: {
      type: Number,
      default: null,
      validate: {
        validator: function (val) {
          if (val === null || val === undefined) return true;
          return val > 0 && val < this.price;
        },
        message: "Discounted price must be greater than 0 and lower than regular price",
      },
    },
    stock: {
      type: Number,
      required: [true, "Stock quantity is required"],
      min: [0, "Stock cannot be negative"],
      default: 0,
    },
    image: {
      type: String,
      required: [true, "Product image URL is required"],
      trim: true,
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: true,
      index: true,
    },
    // Denormalized store name speeds up shop search, cards, and AI catalog summaries
    storeName: {
      type: String,
      required: true,
      trim: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Automatically keep availability in sync with stock count before saving
productSchema.pre("save", async function () {
  this.isAvailable = this.stock > 0;
});

// Add text/compound indexes for fast search, category filtering, and store isolation
productSchema.index({ name: "text", description: "text", category: "text", storeName: "text" });
productSchema.index({ category: 1, price: 1 });

module.exports = mongoose.model("Product", productSchema);
module.exports.GROCERY_CATEGORIES = GROCERY_CATEGORIES;
