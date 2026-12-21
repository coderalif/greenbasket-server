const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");
const Store = require("../models/Store");
const Product = require("../models/Product");
const Order = require("../models/Order");
const Transaction = require("../models/Transaction");
const { createStoreSlug, generateOrderNumber, generateTransactionId } = require("../utils/storeHelper");

/**
 * Seeds realistic initial users, stores, grocery products, orders, and transactions.
 * Run with: npm run seed
 * Pass --reset to wipe existing collections before seeding fresh data.
 */
async function seedDatabase() {
  await connectDB();

  const shouldReset = process.argv.includes("--reset");
  if (shouldReset) {
    await Promise.all([
      User.deleteMany({}),
      Store.deleteMany({}),
      Product.deleteMany({}),
      Order.deleteMany({}),
      Transaction.deleteMany({}),
    ]);
    console.log("Cleared existing database collections.");
  }

  const existingAdmin = await User.findOne({ email: "admin@greenbasket.com" });
  if (existingAdmin && !shouldReset) {
    console.log("Seed data already exists. Pass --reset to re-seed from scratch.");
    await mongoose.disconnect();
    return;
  }

  const adminPassword = await bcrypt.hash("Admin123!", 10);
  const managerPassword = await bcrypt.hash("Manager123!", 10);
  const customerPassword = await bcrypt.hash("Customer123!", 10);

  const admin = await User.create({
    name: "GreenBasket Admin",
    email: "admin@greenbasket.com",
    password: adminPassword,
    role: "admin",
    phone: "+8801711000001",
    address: "Gulshan-2, Dhaka 1212",
  });

  const managerOne = await User.create({
    name: "Nadia Rahman",
    email: "manager@greenbasket.com",
    password: managerPassword,
    role: "store_manager",
    phone: "+8801711000002",
    address: "Banani, Dhaka 1213",
  });

  const managerTwo = await User.create({
    name: "Tariq Mahmud",
    email: "freshharbor@greenbasket.com",
    password: managerPassword,
    role: "store_manager",
    phone: "+8801711000003",
    address: "Dhanmondi, Dhaka 1209",
  });

  const customerOne = await User.create({
    name: "Farhan Ahmed",
    email: "customer@greenbasket.com",
    password: customerPassword,
    role: "customer",
    phone: "+8801811000010",
    address: "House 14, Road 6, Dhanmondi, Dhaka",
  });

  const customerTwo = await User.create({
    name: "Sadia Chowdhury",
    email: "sadia@greenbasket.com",
    password: customerPassword,
    role: "customer",
    phone: "+8801911000020",
    address: "Sector 7, Uttara, Dhaka",
  });

  const storeOne = await Store.create({
    name: "GreenValley Organics",
    slug: createStoreSlug("GreenValley Organics"),
    description: "Farm-fresh organic vegetables, fruits, and pantry essentials.",
    address: "Banani Road 11, Dhaka",
    phone: "+8801711000002",
    managerId: managerOne._id,
  });

  const storeTwo = await Store.create({
    name: "FreshHarbor Mart",
    slug: createStoreSlug("FreshHarbor Mart"),
    description: "Daily dairy, artisan bakery, fresh fish, meat, and household staples.",
    address: "Satmasjid Road, Dhanmondi, Dhaka",
    phone: "+8801711000003",
    managerId: managerTwo._id,
  });

  managerOne.storeId = storeOne._id;
  managerTwo.storeId = storeTwo._id;
  await Promise.all([managerOne.save(), managerTwo.save()]);

  const sampleProducts = [
    {
      name: "Organic Baby Spinach",
      description: "Crisp, triple-washed organic baby spinach harvested daily from local farms.",
      category: "Fresh Vegetables",
      unit: "250 g",
      price: 95,
      discountPrice: 75,
      stock: 42,
      image: "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: true,
    },
    {
      name: "Vine-Ripened Red Tomatoes",
      description: "Juicy, naturally ripened red tomatoes ideal for curries, salads, and sauces.",
      category: "Fresh Vegetables",
      unit: "1 kg",
      price: 110,
      discountPrice: 89,
      stock: 60,
      image: "https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: true,
    },
    {
      name: "Fresh Broccoli Crowns",
      description: "Tender green broccoli florets packed with vitamins and fiber.",
      category: "Fresh Vegetables",
      unit: "500 g",
      price: 140,
      discountPrice: null,
      stock: 4,
      image: "https://images.unsplash.com/photo-1459411621453-7b03977f4bfc?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: false,
    },
    {
      name: "Honeycrisp Red Apples",
      description: "Sweet, crunchy imported Honeycrisp apples hand-selected for freshness.",
      category: "Fresh Fruits",
      unit: "1 kg",
      price: 340,
      discountPrice: 285,
      stock: 35,
      image: "https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: true,
    },
    {
      name: "Ripe Sagar Bananas",
      description: "Naturally sweet local Sagar bananas rich in potassium and energy.",
      category: "Fresh Fruits",
      unit: "12 pcs",
      price: 120,
      discountPrice: null,
      stock: 50,
      image: "https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: false,
    },
    {
      name: "Hass Creamy Avocados",
      description: "Ripe-ready creamy Hass avocados great for toast, smoothies, and guacamole.",
      category: "Fresh Fruits",
      unit: "2 pcs",
      price: 380,
      discountPrice: null,
      stock: 0,
      image: "https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: false,
    },
    {
      name: "Farm Fresh Brown Eggs",
      description: "Free-range grade-A brown eggs from pasture-raised hens.",
      category: "Dairy & Eggs",
      unit: "12 pcs",
      price: 175,
      discountPrice: 155,
      stock: 48,
      image: "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: true,
    },
    {
      name: "Pure Grass-Fed Whole Milk",
      description: "Pasteurized farm-fresh whole milk chilled within hours of milking.",
      category: "Dairy & Eggs",
      unit: "1 L",
      price: 115,
      discountPrice: null,
      stock: 30,
      image: "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: true,
    },
    {
      name: "Greek Strained Natural Yogurt",
      description: "Thick, creamy plain Greek yogurt high in protein with live probiotics.",
      category: "Dairy & Eggs",
      unit: "400 g",
      price: 260,
      discountPrice: 220,
      stock: 18,
      image: "https://images.unsplash.com/photo-1488477181946-6428a0291777?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: false,
    },
    {
      name: "Skinless Chicken Breast Fillets",
      description: "Hygienically processed, tender boneless chicken breast ready to cook.",
      category: "Meat & Fish",
      unit: "1 kg",
      price: 460,
      discountPrice: 410,
      stock: 22,
      image: "https://images.unsplash.com/photo-1604503468506-a8da13d82791?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: true,
    },
    {
      name: "Fresh Rohu Fish Steaks",
      description: "River-caught Rohu fish cleaned and cut into even curry steaks.",
      category: "Meat & Fish",
      unit: "1 kg",
      price: 420,
      discountPrice: null,
      stock: 3,
      image: "https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: false,
    },
    {
      name: "Artisan Multigrain Sourdough",
      description: "Slow-fermented crusty sourdough loaf baked with whole wheat, oats, and seeds.",
      category: "Bakery & Bread",
      unit: "500 g",
      price: 220,
      discountPrice: 185,
      stock: 16,
      image: "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: true,
    },
    {
      name: "Aged Basmati Long-Grain Rice",
      description: "Aromatic extra-long grain Basmati rice ideal for biryani and pulao.",
      category: "Grains & Rice",
      unit: "2 kg",
      price: 390,
      discountPrice: 345,
      stock: 55,
      image: "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: true,
    },
    {
      name: "Cold-Pressed Valencia Orange Juice",
      description: "100% pure squeezed orange juice with zero added sugar or preservatives.",
      category: "Beverages",
      unit: "1 L",
      price: 290,
      discountPrice: 245,
      stock: 25,
      image: "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=700&q=80",
      storeId: storeTwo._id,
      storeName: storeTwo.name,
      isFeatured: false,
    },
    {
      name: "Extra Virgin Cold-Pressed Olive Oil",
      description: "First cold-pressed Mediterranean extra virgin olive oil for healthy cooking.",
      category: "Snacks & Pantry",
      unit: "500 ml",
      price: 890,
      discountPrice: 760,
      stock: 20,
      image: "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: false,
    },
    {
      name: "Sundarbans Raw Multiflora Honey",
      description: "Unprocessed pure natural honey rich in antioxidants and enzymes.",
      category: "Organic & Herbs",
      unit: "500 g",
      price: 550,
      discountPrice: 480,
      stock: 28,
      image: "https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=700&q=80",
      storeId: storeOne._id,
      storeName: storeOne.name,
      isFeatured: true,
    },
  ];

  const createdProducts = await Product.insertMany(sampleProducts);

  // Create two realistic sample orders + transactions for immediate dashboard analytics
  const tranOne = generateTransactionId();
  const orderOne = await Order.create({
    orderNumber: generateOrderNumber(),
    checkoutBatchId: "BATCH-SEED-01",
    customerId: customerOne._id,
    customerName: customerOne.name,
    customerEmail: customerOne.email,
    storeId: storeOne._id,
    storeName: storeOne.name,
    items: [
      {
        productId: createdProducts[0]._id,
        name: createdProducts[0].name,
        image: createdProducts[0].image,
        unit: createdProducts[0].unit,
        price: createdProducts[0].price,
        discountPrice: createdProducts[0].discountPrice,
        effectivePrice: 75,
        quantity: 2,
        lineTotal: 150,
      },
      {
        productId: createdProducts[12]._id,
        name: createdProducts[12].name,
        image: createdProducts[12].image,
        unit: createdProducts[12].unit,
        price: createdProducts[12].price,
        discountPrice: createdProducts[12].discountPrice,
        effectivePrice: 345,
        quantity: 2,
        lineTotal: 690,
      },
    ],
    subtotal: 840,
    discountAmount: 130,
    deliveryCharge: 60,
    totalAmount: 900,
    deliveryInfo: {
      customerName: customerOne.name,
      contactNumber: customerOne.phone,
      deliveryAddress: customerOne.address,
    },
    paymentMethod: "sslcommerz",
    paymentStatus: "Paid",
    orderStatus: "Delivered",
    transactionId: tranOne,
  });

  await Transaction.create({
    transactionId: tranOne,
    orderIds: [orderOne._id],
    orderNumbers: [orderOne.orderNumber],
    customerId: customerOne._id,
    customerName: customerOne.name,
    customerEmail: customerOne.email,
    amount: 900,
    currency: "BDT",
    paymentMethod: "sslcommerz",
    paymentStatus: "Paid",
    paidAt: new Date(),
  });

  const tranTwo = generateTransactionId();
  const orderTwo = await Order.create({
    orderNumber: generateOrderNumber(),
    checkoutBatchId: "BATCH-SEED-02",
    customerId: customerTwo._id,
    customerName: customerTwo.name,
    customerEmail: customerTwo.email,
    storeId: storeTwo._id,
    storeName: storeTwo.name,
    items: [
      {
        productId: createdProducts[6]._id,
        name: createdProducts[6].name,
        image: createdProducts[6].image,
        unit: createdProducts[6].unit,
        price: createdProducts[6].price,
        discountPrice: createdProducts[6].discountPrice,
        effectivePrice: 155,
        quantity: 2,
        lineTotal: 310,
      },
      {
        productId: createdProducts[9]._id,
        name: createdProducts[9].name,
        image: createdProducts[9].image,
        unit: createdProducts[9].unit,
        price: createdProducts[9].price,
        discountPrice: createdProducts[9].discountPrice,
        effectivePrice: 410,
        quantity: 2,
        lineTotal: 820,
      },
    ],
    subtotal: 1130,
    discountAmount: 140,
    deliveryCharge: 0,
    totalAmount: 1130,
    deliveryInfo: {
      customerName: customerTwo.name,
      contactNumber: customerTwo.phone,
      deliveryAddress: customerTwo.address,
    },
    paymentMethod: "cod",
    paymentStatus: "Unpaid",
    orderStatus: "Pending",
    transactionId: tranTwo,
  });

  await Transaction.create({
    transactionId: tranTwo,
    orderIds: [orderTwo._id],
    orderNumbers: [orderTwo.orderNumber],
    customerId: customerTwo._id,
    customerName: customerTwo.name,
    customerEmail: customerTwo.email,
    amount: 1130,
    currency: "BDT",
    paymentMethod: "cod",
    paymentStatus: "Unpaid",
  });

  console.log("Seeded GreenBasket database successfully:");
  console.log(`- Admin: ${admin.email} / Admin123!`);
  console.log(`- Store Manager 1: ${managerOne.email} / Manager123!`);
  console.log(`- Store Manager 2: ${managerTwo.email} / Manager123!`);
  console.log(`- Customer: ${customerOne.email} / Customer123!`);
  console.log(`- Products created: ${createdProducts.length}`);

  await mongoose.disconnect();
}

seedDatabase().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});
