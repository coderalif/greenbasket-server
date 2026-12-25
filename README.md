# GreenBasket — Smart Grocery Marketplace & Delivery System (Server)

## Project Purpose
Backend REST API for GreenBasket, powering role-based authentication (Customer, Store Manager, Admin), store-isolated inventory and order management, MongoDB aggregation analytics, SSLCommerz Sandbox payment processing with callbacks, and a Google Gemini AI Grocery Shopping Assistant.

## Live API URL
- **Deployed Server:** https://greenbasket-server-1-321.vercel.app
- **Live Client:** https://greenbasket-client-o1.vercel.app

## Key Features
- **Custom JWT & Google Auth:** `bcryptjs` password hashing, JWT issuance/verification (`verifyToken`, `requireRole`), Firebase ID token verification using Google RS256 public certificates, and automatic store provisioning for Store Managers.
- **Product Search, Filtering & Pagination:** Text search, category, store, effective price range, stock/sale filters, computed-field sorting, and pagination metadata.
- **MongoDB Aggregation Analytics:** Dedicated aggregation pipelines for Admin, Store Manager, and Customer dashboards.
- **Checkout & SSLCommerz Integration:** Server-side price/stock validation, multi-store cart splitting into store-scoped orders, Cash on Delivery, and SSLCommerz `/success`, `/fail`, `/cancel`, and `/ipn` callbacks.
- **Gemini AI Grocery Assistant:** Injects live MongoDB product catalog context into Google Gemini (`@google/genai`) to return conversational shopping advice and clickable catalog matches.

## NPM Packages Used
- `express` — Web framework & REST routing
- `mongoose` — MongoDB ODM, schemas, and aggregation pipelines
- `cors` — Origin-controlled cross-origin resource sharing
- `dotenv` — Environment variable loading
- `better-auth` & `mongodb` — BetterAuth Google OAuth 2.0 & MongoDB adapter
- `stripe` — Stripe Checkout online payment gateway
- `bcryptjs` — Password hashing and verification
- `jsonwebtoken` — Custom JWT signing and verification
- `axios` — SSLCommerz payment initialization/validation and cert fetching
- `@google/genai` — Official Google Gemini API SDK
- `nodemon` *(devDependency)* — Auto-reloading during local development

## Environment Variables
Copy `.env.example` to `.env` and configure:
- `MONGODB_URI`
- `JWT_SECRET` & `BETTER_AUTH_SECRET`
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`
- `CLIENT_URL` & `SERVER_URL`
- `STRIPE_SECRET_KEY`
- `SSLCOMMERZ_STORE_ID` & `SSLCOMMERZ_STORE_PASSWD` (optional)
- `GEMINI_API_KEY`

## Local Setup & Seeding
```bash
npm install
npm run seed
npm run dev
```

## Demo Seed Accounts (after running `npm run seed`)
- **Admin:** `admin@greenbasket.com` / `Admin123!`
- **Store Manager:** `manager@greenbasket.com` / `Manager123!`
- **Customer:** `customer@greenbasket.com` / `Customer123!`
