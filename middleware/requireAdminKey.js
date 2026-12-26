const crypto = require("crypto");
const { AppError } = require("./errorHandler");

const requireAdminKey = (req, res, next) => {
  const configuredKey = process.env.ADMIN_API_KEY;
  if (!configuredKey) {
    return next(new AppError("Admin API key is not configured on this server", 503));
  }

  const providedKey = req.header("x-admin-key") || "";
  const bufA = Buffer.from(configuredKey, "utf8");
  const bufB = Buffer.from(providedKey, "utf8");
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return next(new AppError("Invalid admin key", 403));
  }

  return next();
};

module.exports = requireAdminKey;
