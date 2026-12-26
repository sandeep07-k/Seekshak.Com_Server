const express = require("express");
const dotenv = require("dotenv");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");
const mongoose = require("mongoose");

// Load environment variables first
dotenv.config();

const connectDB = require("./config/db");
const { isFirebaseConfigured } = require("./config/firebase");
const { getStorageProvider } = require("./utils/storage");
const { AppError, notFoundHandler, errorHandler } = require("./middleware/errorHandler");

// Route imports
const authRoutes = require("./routes/authRoutes");
const emailOtpRoutes = require("./routes/emailOtpRoutes");
const userRoutes = require("./routes/userRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const locationRoutes = require("./routes/locationRoutes");
const postRoutes = require("./routes/postRoutes");
const tuitionsRoutes = require("./routes/tuitionsRoutes");
const applicationRoutes = require("./routes/applicationRoutes");
const savedPostRoutes = require("./routes/savedPostRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const kycRoutes = require("./routes/kycRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

// Trust reverse proxy in production (Render, Railway, Nginx, etc.)
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// Security headers & gzip compression
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(compression());

// CORS configured for Seekshak.com and local web development
const defaultOrigins = [
  "https://seekshak.com",
  "https://www.seekshak.com",
  "http://localhost:3000",
  "http://localhost:5173",
];
const envOrigins = (process.env.CORS_ORIGINS || process.env.CLIENT_URL || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const allowedOrigins = Array.from(new Set([...defaultOrigins, ...envOrigins]));

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser clients (curl, mobile apps, Postman) with no Origin header
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new AppError(`CORS policy blocked origin: ${origin}`, 403));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Body parsing & cookies (preserve rawBody for Razorpay webhook HMAC verification)
app.use(
  express.json({
    limit: "1mb",
    verify: (req, res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith("/api/payments/webhook")) {
        req.rawBody = buf;
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser());

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests, please try again later." },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many auth attempts, please try again later." },
});

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many OTP requests, please try again shortly." },
});

app.use("/api", apiLimiter);

// Static uploads folder
const uploadsPath = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsPath)) {
  fs.mkdirSync(uploadsPath, { recursive: true });
}
app.use("/uploads", express.static(uploadsPath));

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    service: "seekshak-backend",
    status: "ok",
    roles: ["student", "tutor"],
    dbConnected: mongoose.connection.readyState === 1,
    firebaseConfigured: isFirebaseConfigured,
    storageProvider: getStorageProvider(),
    timestamp: new Date().toISOString(),
  });
});

// Mount routes
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/email", otpLimiter, emailOtpRoutes);
app.use("/api/user", userRoutes);
app.use("/api/image", uploadRoutes);
app.use("/api/location", locationRoutes);
app.use("/api/posts", postRoutes);
app.use("/api/tuitions", tuitionsRoutes);
app.use("/api/applications", applicationRoutes);
app.use("/api/saved", savedPostRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/kyc", kycRoutes);
app.use("/api/admin", adminRoutes);

// 404 & Error handling
app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  if (!process.env.JWT_SECRET) {
    console.error("FATAL: JWT_SECRET is not set in environment variables.");
    process.exit(1);
  }

  try {
    await connectDB();
  } catch (err) {
    console.error(`MongoDB Connection Failed: ${err.message}`);
    process.exit(1);
  }

  const server = app.listen(PORT, () => {
    console.log(`Seekshak.com API running on port ${PORT} (${process.env.NODE_ENV || "development"})`);
  });

  const shutdown = (signal) => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    server.close(async () => {
      await mongoose.connection.close(false);
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

if (require.main === module) {
  startServer();
}

module.exports = app;
