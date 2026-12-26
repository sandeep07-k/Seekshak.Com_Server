const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const { AUTH_COOKIE_NAME } = require("../utils/helpers");

const extractToken = (req) => {
  const authHeader = req.header("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    return req.cookies[AUTH_COOKIE_NAME];
  }
  return null;
};

const requireAuth = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Enforce immediate suspension/deletion when DB is connected
    if (mongoose.connection.readyState === 1) {
      const activeUser = await User.findOne({ userId: decoded.userId })
        .select("isActive role")
        .lean();
      if (!activeUser) {
        return res.status(401).json({ success: false, message: "Account no longer exists" });
      }
      if (!activeUser.isActive) {
        return res.status(403).json({
          success: false,
          message: "Account is suspended. Please contact support.",
        });
      }
      decoded.role = activeUser.role;
    }

    req.user = decoded;
    return next();
  } catch (err) {
    const message =
      err.name === "TokenExpiredError" ? "Session expired, please log in again" : "Invalid token";
    return res.status(401).json({ success: false, message });
  }
};

const optionalAuth = (req, res, next) => {
  const token = extractToken(req);
  if (!token) return next();

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    req.user = null;
  }
  return next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `Access denied. Allowed roles: ${roles.join(", ")}`,
    });
  }
  return next();
};

module.exports = requireAuth;
module.exports.requireAuth = requireAuth;
module.exports.optionalAuth = optionalAuth;
module.exports.requireRole = requireRole;
