/**
 * Handles unmatched API routes with a clean JSON 404 response.
 */
function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

/**
 * Central Express error handler that translates Mongoose, JWT, and custom errors
 * into consistent, user-friendly JSON responses.
 */
function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || "An unexpected server error occurred.";

  // Mongoose validation error (e.g., invalid enum, missing required fields)
  if (err.name === "ValidationError") {
    statusCode = 400;
    const errors = Object.values(err.errors).map((item) => item.message);
    message = errors[0] || "Validation failed.";
  }

  // Mongoose invalid ObjectId cast error
  if (err.name === "CastError") {
    statusCode = 400;
    message = `Invalid identifier format for ${err.path}.`;
  }

  // MongoDB duplicate key error (e.g., duplicate email)
  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern || {})[0] || "field";
    message = `An account or record with this ${field} already exists.`;
  }

  res.status(statusCode).json({
    success: false,
    message,
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
