const axios = require("axios");
const jwt = require("jsonwebtoken");
const env = require("../config/env");

const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

// Cache Google public certificates in memory to avoid refetching on every Google login
let cachedCerts = null;
let certsExpiresAt = 0;

/**
 * Fetches and caches Firebase Auth public X.509 certificates from Google.
 */
async function getFirebasePublicCerts() {
  const now = Date.now();
  if (cachedCerts && now < certsExpiresAt) {
    return cachedCerts;
  }

  const response = await axios.get(FIREBASE_CERTS_URL, { timeout: 8000 });
  const cacheControl = response.headers["cache-control"] || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = response.data;
  certsExpiresAt = now + maxAgeSeconds * 1000;
  return cachedCerts;
}

/**
 * Verifies a Firebase ID token cryptographically using Google's RS256 public certificates.
 * Ensures the token belongs to the configured Firebase project and has not expired.
 */
async function verifyFirebaseIdToken(idToken) {
  if (!env.firebaseProjectId) {
    throw new Error("FIREBASE_PROJECT_ID is not configured on the server.");
  }

  const decodedComplete = jwt.decode(idToken, { complete: true });
  if (!decodedComplete || !decodedComplete.header || !decodedComplete.header.kid) {
    throw new Error("Invalid Firebase ID token format.");
  }

  const certs = await getFirebasePublicCerts();
  const publicKey = certs[decodedComplete.header.kid];
  if (!publicKey) {
    throw new Error("Unable to find matching Firebase signing certificate.");
  }

  const verified = jwt.verify(idToken, publicKey, {
    algorithms: ["RS256"],
    audience: env.firebaseProjectId,
    issuer: `https://securetoken.google.com/${env.firebaseProjectId}`,
  });

  if (!verified.email) {
    throw new Error("Google account email is missing from Firebase token.");
  }

  return verified;
}

module.exports = { verifyFirebaseIdToken };
