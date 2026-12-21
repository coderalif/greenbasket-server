const express = require("express");
const { GoogleGenAI } = require("@google/genai");
const Product = require("../models/Product");
const env = require("../config/env");

const router = express.Router();

/**
 * POST /api/ai/assistant
 * AI Grocery Shopping Assistant powered by Google Gemini.
 * Injects live GreenBasket product inventory into the system prompt so recommendations
 * reference real products, units, prices, discounts, and out-of-stock alternatives.
 */
router.post("/assistant", async (req, res) => {
  const { message, history = [] } = req.body;

  if (!message || !String(message).trim()) {
    return res.status(400).json({
      success: false,
      message: "Please type a grocery question or request first.",
    });
  }

  if (!env.geminiApiKey) {
    return res.status(503).json({
      success: false,
      message:
        "Gemini API key is not configured yet. Please add GEMINI_API_KEY in server environment variables.",
    });
  }

  // Load up to 60 catalog items (including out-of-stock so AI can suggest available alternatives)
  const catalog = await Product.find({})
    .select("_id name category unit price discountPrice stock storeName image isAvailable")
    .sort({ isAvailable: -1, isFeatured: -1, createdAt: -1 })
    .limit(60)
    .lean();

  const catalogLines = catalog
    .map((p) => {
      const effective = p.discountPrice && p.discountPrice < p.price ? p.discountPrice : p.price;
      const discountNote =
        p.discountPrice && p.discountPrice < p.price ? ` (on sale from ৳${p.price})` : "";
      const stockStatus = p.stock > 0 ? `In Stock (${p.stock})` : "OUT OF STOCK";
      return `- [ID:${p._id}] ${p.name} | Category: ${p.category} | Unit: ${p.unit} | Price: ৳${effective}${discountNote} | Store: ${p.storeName} | ${stockStatus}`;
    })
    .join("\n");

  const systemInstruction = `You are GreenBasket AI, a helpful, concise, friendly grocery shopping assistant for GreenBasket Smart Grocery Marketplace.
Your responsibilities:
1. Answer grocery, cooking, nutrition, storage, and unit/quantity questions clearly (e.g., converting kg/g/L/pcs for family sizes).
2. Recommend relevant products strictly from the live GreenBasket catalog below, mentioning exact name, unit, price in BDT (৳), and store name.
3. If a requested item is OUT OF STOCK or not in the catalog, apologize briefly and proactively suggest the closest in-stock alternatives from the catalog.
4. Build practical weekly shopping lists or meal-based grocery bundles tailored to the user's budget, family size, or dish.
5. Keep answers well-structured with bullet points. Never invent fake products or prices outside the catalog when recommending store items.
6. At the very end of your response, on a new line, output strictly: RECOMMENDED_IDS: id1,id2,id3 (listing up to 4 matching in-stock product IDs from the catalog, or NONE if none apply).

Live GreenBasket Product Catalog:
${catalogLines || "No products currently in catalog."}`;

  try {
    const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });

    // Format last few turns of conversation history for contextual follow-ups
    const recentHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .map((item) => `${item.role === "user" ? "Customer" : "Assistant"}: ${item.text}`)
          .join("\n")
      : "";

    const prompt = recentHistory
      ? `Previous conversation:\n${recentHistory}\n\nCustomer: ${String(message).trim()}`
      : String(message).trim();

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        systemInstruction,
        temperature: 0.6,
        maxOutputTokens: 700,
      },
    });

    const rawText = response?.text || "Sorry, I could not generate a suggestion right now.";

    // Parse optional trailing RECOMMENDED_IDS line so the UI can show clickable product cards
    let cleanReply = rawText;
    let recommendedProducts = [];
    const match = rawText.match(/RECOMMENDED_IDS:\s*([^\n\r]+)/i);

    if (match) {
      cleanReply = rawText.replace(match[0], "").trim();
      const rawIds = match[1]
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id && id.toUpperCase() !== "NONE");

      if (rawIds.length > 0) {
        const catalogMap = new Map(catalog.map((item) => [String(item._id), item]));
        recommendedProducts = rawIds
          .map((id) => catalogMap.get(id))
          .filter(Boolean)
          .slice(0, 4);
      }
    }

    return res.status(200).json({
      success: true,
      reply: cleanReply,
      recommendedProducts,
    });
  } catch (error) {
    const status = error?.status || error?.response?.status || 500;
    const isQuotaError =
      status === 429 || String(error?.message || "").toLowerCase().includes("quota");

    return res.status(isQuotaError ? 429 : 502).json({
      success: false,
      message: isQuotaError
        ? "AI assistant usage limit reached temporarily. Please wait a minute and try again."
        : "AI assistant could not process your request right now. Please try again.",
    });
  }
});

module.exports = router;
