const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { uploadsDir, kycUploadsDir } = require("../middleware/upload");

const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

const getStorageProvider = () => {
  const configured = String(process.env.STORAGE_PROVIDER || "").trim().toLowerCase();
  if (configured === "local") return "local";
  if (configured === "cloudinary") return isCloudinaryConfigured() ? "cloudinary" : "local";
  return isCloudinaryConfigured() ? "cloudinary" : "local";
};

const signCloudinaryParams = (params, apiSecret) => {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return crypto.createHash("sha1").update(`${sorted}${apiSecret}`).digest("hex");
};

const removeLocalFileSafe = (baseDir, target) => {
  if (!target) return;
  try {
    const filename = path.basename(String(target).split("?")[0]);
    if (!filename || filename.includes("..")) return;
    const fullPath = path.resolve(baseDir, filename);
    if (!fullPath.startsWith(path.resolve(baseDir) + path.sep)) return;
    if (fs.existsSync(fullPath)) {
      fs.unlink(fullPath, (err) => {
        if (err && err.code !== "ENOENT") {
          console.warn("Failed to remove local file:", err.message);
        }
      });
    }
  } catch (err) {
    console.warn("Error removing local file:", err.message);
  }
};

const uploadToCloudinary = async ({ filePath, mimeType, originalName, folder, type, resourceType, publicId }) => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign = {
    folder,
    public_id: publicId,
    timestamp,
    type,
  };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  const fileBuffer = fs.readFileSync(filePath);
  const form = new FormData();
  form.append("file", new Blob([fileBuffer], { type: mimeType }), originalName || path.basename(filePath));
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("folder", folder);
  form.append("public_id", publicId);
  form.append("type", type);
  form.append("signature", signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`;
  const response = await fetch(endpoint, { method: "POST", body: form });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.error?.message || `Cloudinary upload failed (${response.status})`);
  }

  // Delete temp local file after successful cloud upload
  removeLocalFileSafe(path.dirname(filePath), path.basename(filePath));

  return {
    url: data.secure_url,
    publicId: data.public_id,
    resourceType: data.resource_type || resourceType,
    format: data.format || "",
  };
};

const destroyFromCloudinary = async ({ publicId, resourceType = "image", type = "upload" }) => {
  if (!publicId || !isCloudinaryConfigured()) return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign = { public_id: publicId, timestamp, type };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  const body = new URLSearchParams({
    public_id: publicId,
    api_key: apiKey,
    timestamp: String(timestamp),
    type,
    signature,
  });

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`;
  await fetch(endpoint, { method: "POST", body }).catch((err) => {
    console.warn("Cloudinary delete failed:", err.message);
  });
};

// Public profile avatar upload
const uploadPublicProfileImage = async ({ file, userId, req }) => {
  if (getStorageProvider() === "cloudinary") {
    const publicId = `${userId}_${Date.now()}`;
    const uploaded = await uploadToCloudinary({
      filePath: file.path,
      mimeType: file.mimetype,
      originalName: file.originalname,
      folder: "seekshak/profiles",
      type: "upload",
      resourceType: "image",
      publicId,
    });
    return {
      provider: "cloudinary",
      url: uploaded.url,
      publicId: uploaded.publicId,
    };
  }

  const baseUrl = process.env.PUBLIC_BASE_URL
    ? process.env.PUBLIC_BASE_URL.replace(/\/$/, "")
    : `${req.protocol}://${req.get("host")}`;
  return {
    provider: "local",
    url: `${baseUrl}/uploads/${file.filename}`,
    publicId: "",
  };
};

const deletePublicProfileImage = async ({ url, publicId }) => {
  if (publicId && isCloudinaryConfigured()) {
    await destroyFromCloudinary({ publicId, resourceType: "image", type: "upload" });
    return;
  }
  removeLocalFileSafe(uploadsDir, url);
};

// Private KYC document upload (authenticated delivery on Cloudinary; private_uploads locally)
const uploadPrivateKycDocument = async ({ file, userId, docType }) => {
  const resourceType = file.mimetype === "application/pdf" ? "raw" : "image";

  if (getStorageProvider() === "cloudinary") {
    const publicId = `${userId}_${docType}_${Date.now()}`;
    const uploaded = await uploadToCloudinary({
      filePath: file.path,
      mimeType: file.mimetype,
      originalName: file.originalname,
      folder: "seekshak/kyc",
      type: "authenticated",
      resourceType,
      publicId,
    });
    return {
      storageProvider: "cloudinary",
      filename: "",
      publicId: uploaded.publicId,
      resourceType: uploaded.resourceType,
      format: uploaded.format || path.extname(file.filename).replace(".", ""),
    };
  }

  return {
    storageProvider: "local",
    filename: file.filename,
    publicId: "",
    resourceType,
    format: path.extname(file.filename).replace(".", ""),
  };
};

const deletePrivateKycDocument = async (doc) => {
  if (!doc) return;
  if (doc.storageProvider === "cloudinary" && doc.publicId) {
    await destroyFromCloudinary({
      publicId: doc.publicId,
      resourceType: doc.resourceType || "image",
      type: "authenticated",
    });
    return;
  }
  removeLocalFileSafe(kycUploadsDir, doc.filename);
};

// Short-lived signed download URL for private Cloudinary KYC documents
const getPrivateKycSignedUrl = (doc, expiresInSec = 300) => {
  if (!doc?.publicId || !isCloudinaryConfigured()) return null;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const timestamp = Math.floor(Date.now() / 1000);
  const expiresAt = timestamp + expiresInSec;
  const resourceType = doc.resourceType || "image";

  const paramsToSign = {
    expires_at: expiresAt,
    format: doc.format || undefined,
    public_id: doc.publicId,
    timestamp,
    type: "authenticated",
  };
  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  const query = new URLSearchParams({
    api_key: apiKey,
    expires_at: String(expiresAt),
    public_id: doc.publicId,
    signature,
    timestamp: String(timestamp),
    type: "authenticated",
    ...(doc.format ? { format: doc.format } : {}),
  });

  return `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/download?${query.toString()}`;
};

module.exports = {
  isCloudinaryConfigured,
  getStorageProvider,
  signCloudinaryParams,
  uploadPublicProfileImage,
  deletePublicProfileImage,
  uploadPrivateKycDocument,
  deletePrivateKycDocument,
  getPrivateKycSignedUrl,
};
