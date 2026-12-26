const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { AppError } = require("./errorHandler");

const uploadsDir = path.join(__dirname, "../uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Private directory for KYC docs — NEVER exposed via express.static
const kycUploadsDir = path.join(__dirname, "../private_uploads/kyc");
if (!fs.existsSync(kycUploadsDir)) {
  fs.mkdirSync(kycUploadsDir, { recursive: true });
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const ALLOWED_KYC_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] || ".jpg";
    const unique = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
    cb(null, `profile-${unique}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
    return cb(new AppError("Only JPG, PNG, WebP, and GIF images are allowed", 400));
  }
  return cb(null, true);
};

const uploadProfileImage = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 1,
  },
});

const kycStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, kycUploadsDir),
  filename: (req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] || ".bin";
    const unique = `${Date.now()}-${crypto.randomBytes(10).toString("hex")}`;
    cb(null, `kyc-${unique}${ext}`);
  },
});

const kycFileFilter = (req, file, cb) => {
  if (!ALLOWED_KYC_MIME_TYPES.has(file.mimetype)) {
    return cb(new AppError("KYC documents must be JPG, PNG, WebP, or PDF", 400));
  }
  return cb(null, true);
};

const uploadKycDocuments = multer({
  storage: kycStorage,
  fileFilter: kycFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB per document
    files: 3,
  },
});

module.exports = {
  uploadsDir,
  kycUploadsDir,
  uploadProfileImage,
  uploadKycDocuments,
};
