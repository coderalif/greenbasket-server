const jwt = require("jsonwebtoken");
const env = require("../config/env");

/**
 * Generates a signed Custom JWT token containing the user's id and role.
 */
function signToken(user) {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

/**
 * Verifies a Custom JWT token and returns the decoded payload.
 */
function verifyJwtToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

/**
 * Strips sensitive fields from a User document before sending it to the client.
 */
function sanitizeUser(userDoc, storeDoc = null) {
  const user = userDoc.toObject ? userDoc.toObject() : { ...userDoc };
  delete user.password;
  delete user.__v;

  if (storeDoc) {
    user.store = {
      _id: storeDoc._id,
      name: storeDoc.name,
      slug: storeDoc.slug,
      address: storeDoc.address,
      phone: storeDoc.phone,
      logo: storeDoc.logo,
      isActive: storeDoc.isActive,
    };
  }

  return user;
}

module.exports = {
  signToken,
  verifyJwtToken,
  sanitizeUser,
};
