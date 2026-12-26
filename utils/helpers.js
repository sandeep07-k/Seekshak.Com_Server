const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const AUTH_COOKIE_NAME = "seekshak_token";

const formatDDMMYYYY = (date = new Date()) => {
  const d = new Date(date);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
};

const normalizePhone = (phone) => {
  if (!phone || typeof phone !== "string") return "";
  let cleaned = phone.replace(/[\s\-()]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^91\d{10}$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
};

const generateUserId = async (UserModel, role) => {
  const normalizedRole = String(role || "").toLowerCase();
  let prefix;
  if (normalizedRole === "student") prefix = "std_";
  else if (normalizedRole === "tutor") prefix = "tut_";
  else throw new Error("Invalid role. Only 'student' and 'tutor' are supported.");

  for (let i = 0; i < 15; i += 1) {
    const suffix = crypto.randomInt(100000, 999999);
    const candidate = `${prefix}${suffix}`;
    const exists = await UserModel.exists({ userId: candidate });
    if (!exists) return candidate;
  }

  return `${prefix}${Date.now().toString(36)}`;
};

const calcHaversineKm = (lat1, lon1, lat2, lon2) => {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
};

const sanitizeUser = (user) => {
  if (!user) return null;
  const obj = typeof user.toObject === "function" ? user.toObject() : { ...user };
  delete obj.passwordHash;
  delete obj.__v;
  return obj;
};

const sanitizePublicTutor = (user) => {
  if (!user) return null;
  const obj = typeof user.toObject === "function" ? user.toObject() : { ...user };
  return {
    _id: obj._id,
    userId: obj.userId,
    name: obj.name || "Unnamed Tutor",
    role: obj.role,
    profileImage: obj.profileImage || "",
    sublocality: obj.sublocality || "",
    area: obj.area || "",
    city: obj.city || "",
    state: obj.state || "",
    country: obj.country || "",
    approxArea: obj.approxArea || "",
    tutorProfile: obj.tutorProfile || {},
    isVerified: Boolean(obj.isVerified),
    createdAt: obj.createdAt,
  };
};

const parsePagination = (query, defaultLimit = 12, maxLimit = 50) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

const buildPaginationMeta = (total, page, limit) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
  hasNextPage: page * limit < total,
  hasPrevPage: page > 1,
});

const signToken = (user) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  return jwt.sign(
    {
      id: user._id.toString(),
      userId: user.userId,
      role: user.role,
      phone: user.phone || undefined,
      email: user.email || undefined,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
};

const getCookieOptions = () => {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  };
};

const setAuthCookie = (res, token) => {
  res.cookie(AUTH_COOKIE_NAME, token, getCookieOptions());
};

const clearAuthCookie = (res) => {
  const { maxAge, ...opts } = getCookieOptions();
  res.clearCookie(AUTH_COOKIE_NAME, opts);
};

const buildFileUrl = (req, filename) => {
  const baseUrl = process.env.PUBLIC_BASE_URL
    ? process.env.PUBLIC_BASE_URL.replace(/\/$/, "")
    : `${req.protocol}://${req.get("host")}`;
  return `${baseUrl}/uploads/${filename}`;
};

const isValidCoordinatePair = (lat, lon) => {
  const latitude = Number(lat);
  const longitude = Number(lon);
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
};

const escapeRegex = (str = "") => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

module.exports = {
  AUTH_COOKIE_NAME,
  formatDDMMYYYY,
  normalizePhone,
  generateUserId,
  calcHaversineKm,
  sanitizeUser,
  sanitizePublicTutor,
  parsePagination,
  buildPaginationMeta,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  buildFileUrl,
  isValidCoordinatePair,
  escapeRegex,
};
