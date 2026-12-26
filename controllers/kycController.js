const fs = require("fs");
const path = require("path");
const TutorKyc = require("../models/TutorKyc");
const User = require("../models/User");
const { kycUploadsDir } = require("../middleware/upload");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { parsePagination, buildPaginationMeta } = require("../utils/helpers");
const { notifyUser } = require("../utils/notify");
const {
  uploadPrivateKycDocument,
  deletePrivateKycDocument,
  getPrivateKycSignedUrl,
} = require("../utils/storage");

const FIELD_TO_DOC_TYPE = {
  idFront: "id_front",
  idBack: "id_back",
  qualificationProof: "qualification_proof",
};

const safeDeleteKycFile = (filename) => {
  if (!filename) return;
  try {
    const cleanName = path.basename(filename);
    const fullPath = path.resolve(kycUploadsDir, cleanName);
    if (!fullPath.startsWith(path.resolve(kycUploadsDir) + path.sep)) return;
    if (fs.existsSync(fullPath)) {
      fs.unlink(fullPath, (err) => {
        if (err && err.code !== "ENOENT") console.warn("Failed to remove KYC file:", err.message);
      });
    }
  } catch (err) {
    console.warn("Error cleaning KYC file:", err.message);
  }
};

const cleanupUploadedFiles = (filesObj = {}) => {
  Object.values(filesObj)
    .flat()
    .forEach((f) => safeDeleteKycFile(f.filename));
};

const formatKycResponse = (kyc) => ({
  _id: kyc._id,
  tutorUserId: kyc.tutorUserId,
  status: kyc.status,
  idType: kyc.idType,
  idLast4: kyc.idLast4 || "",
  qualificationNote: kyc.qualificationNote || "",
  documents: (kyc.documents || []).map((d) => ({
    docType: d.docType,
    originalName: d.originalName,
    mimeType: d.mimeType,
    size: d.size,
    uploadedAt: d.uploadedAt,
  })),
  submittedAt: kyc.submittedAt,
  reviewedAt: kyc.reviewedAt || null,
  rejectionReason: kyc.rejectionReason || "",
  updatedAt: kyc.updatedAt,
});

const streamKycDocument = (kyc, docType, req, res) => {
  const doc = (kyc.documents || []).find((d) => d.docType === docType);
  if (!doc) throw new AppError("KYC document not found", 404);

  // Cloud storage: return or redirect to a short-lived signed authenticated URL
  if (doc.storageProvider === "cloudinary" && doc.publicId) {
    const signedUrl = getPrivateKycSignedUrl(doc, 300);
    if (!signedUrl) throw new AppError("Unable to generate signed document URL", 500);
    if (req.query.mode === "json") {
      return res.status(200).json({ success: true, signedUrl, expiresInSec: 300 });
    }
    return res.redirect(302, signedUrl);
  }

  const cleanName = path.basename(doc.filename);
  const fullPath = path.resolve(kycUploadsDir, cleanName);
  if (!fullPath.startsWith(path.resolve(kycUploadsDir) + path.sep) || !fs.existsSync(fullPath)) {
    throw new AppError("Document file missing from server storage", 404);
  }

  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (doc.mimeType) res.setHeader("Content-Type", doc.mimeType);
  return res.sendFile(fullPath);
};

// POST /api/kyc/submit  (Protected — tutor only, multipart/form-data)
exports.submitKyc = asyncHandler(async (req, res) => {
  const files = req.files || {};
  const { idType, idLast4 = "", qualificationNote = "" } = req.body;

  if (!idType || !["aadhaar", "pan", "driving_license", "passport", "voter_id"].includes(idType)) {
    cleanupUploadedFiles(files);
    throw new AppError(
      "idType must be one of: aadhaar, pan, driving_license, passport, voter_id",
      400
    );
  }

  if (idLast4 && !/^[A-Za-z0-9]{4}$/.test(String(idLast4).trim())) {
    cleanupUploadedFiles(files);
    throw new AppError("idLast4 must be exactly the last 4 digits/characters only", 400);
  }

  if (!files.idFront || !files.idFront.length) {
    cleanupUploadedFiles(files);
    throw new AppError("Please upload the front image/PDF of your ID under 'idFront'", 400);
  }

  const tutor = await User.findOne({ userId: req.user.userId });
  if (!tutor) {
    cleanupUploadedFiles(files);
    throw new AppError("Tutor account not found", 404);
  }

  const existing = await TutorKyc.findOne({ tutorUserId: tutor.userId });
  if (existing && existing.status === "approved") {
    cleanupUploadedFiles(files);
    throw new AppError("Your account is already verified", 409);
  }
  if (existing && existing.status === "pending") {
    cleanupUploadedFiles(files);
    throw new AppError("Your KYC submission is already under review", 409);
  }

  const newDocs = [];
  for (const [field, docType] of Object.entries(FIELD_TO_DOC_TYPE)) {
    const file = files[field]?.[0];
    if (file) {
      const stored = await uploadPrivateKycDocument({ file, userId: tutor.userId, docType });
      newDocs.push({
        docType,
        storageProvider: stored.storageProvider,
        filename: stored.filename,
        publicId: stored.publicId,
        resourceType: stored.resourceType,
        format: stored.format,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        uploadedAt: new Date(),
      });
    }
  }

  let kyc;
  if (existing) {
    const oldDocs = [...existing.documents];
    existing.status = "pending";
    existing.idType = idType;
    existing.idLast4 = String(idLast4).trim().toUpperCase();
    existing.qualificationNote = String(qualificationNote).trim();
    existing.documents = newDocs;
    existing.submittedAt = new Date();
    existing.reviewedAt = undefined;
    existing.rejectionReason = "";
    existing.adminNote = "";
    await existing.save();
    await Promise.all(oldDocs.map((d) => deletePrivateKycDocument(d)));
    kyc = existing;
  } else {
    kyc = await TutorKyc.create({
      tutor: tutor._id,
      tutorUserId: tutor.userId,
      status: "pending",
      idType,
      idLast4: String(idLast4).trim().toUpperCase(),
      qualificationNote: String(qualificationNote).trim(),
      documents: newDocs,
      submittedAt: new Date(),
    });
  }

  tutor.kycStatus = "pending";
  tutor.isVerified = false;
  await tutor.save();

  res.status(201).json({
    success: true,
    message: "KYC documents submitted for review. You'll be notified once verified.",
    kyc: formatKycResponse(kyc),
  });
});

// GET /api/kyc/me  (Protected — tutor only)
exports.getMyKyc = asyncHandler(async (req, res) => {
  const kyc = await TutorKyc.findOne({ tutorUserId: req.user.userId });
  if (!kyc) {
    return res.status(200).json({
      success: true,
      kycStatus: "none",
      isVerified: false,
      kyc: null,
    });
  }

  res.status(200).json({
    success: true,
    kycStatus: kyc.status,
    isVerified: kyc.status === "approved",
    kyc: formatKycResponse(kyc),
  });
});

// GET /api/kyc/me/documents/:docType  (Protected — tutor views own private doc)
exports.getMyKycDocument = asyncHandler(async (req, res) => {
  const kyc = await TutorKyc.findOne({ tutorUserId: req.user.userId });
  if (!kyc) throw new AppError("No KYC submission found", 404);
  return streamKycDocument(kyc, req.params.docType, req, res);
});

// GET /api/kyc/admin/list  (Admin key protected)
exports.adminListKyc = asyncHandler(async (req, res) => {
  const { status = "pending" } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 50);

  const filter = {};
  if (status && ["pending", "approved", "rejected"].includes(String(status))) {
    filter.status = String(status);
  }

  const [items, total] = await Promise.all([
    TutorKyc.find(filter)
      .populate("tutor", "userId name email phone city area tutorProfile.subjects")
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limit),
    TutorKyc.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    submissions: items.map((k) => ({
      ...formatKycResponse(k),
      adminNote: k.adminNote || "",
      tutor: k.tutor,
    })),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/kyc/admin/:tutorUserId/documents/:docType  (Admin key protected)
exports.adminGetKycDocument = asyncHandler(async (req, res) => {
  const kyc = await TutorKyc.findOne({ tutorUserId: req.params.tutorUserId });
  if (!kyc) throw new AppError("KYC submission not found", 404);
  return streamKycDocument(kyc, req.params.docType, req, res);
});

// POST /api/kyc/admin/:tutorUserId/review  (Admin key protected)
exports.adminReviewKyc = asyncHandler(async (req, res) => {
  const { decision, rejectionReason = "", adminNote = "" } = req.body;
  const kyc = await TutorKyc.findOne({ tutorUserId: req.params.tutorUserId });
  if (!kyc) throw new AppError("KYC submission not found", 404);

  if (decision === "reject" && !rejectionReason.trim()) {
    throw new AppError("Please provide a rejectionReason when rejecting KYC", 400);
  }

  kyc.status = decision === "approve" ? "approved" : "rejected";
  kyc.reviewedAt = new Date();
  kyc.rejectionReason = decision === "reject" ? rejectionReason.trim() : "";
  kyc.adminNote = adminNote.trim();
  await kyc.save();

  const updatedTutor = await User.findOneAndUpdate(
    { userId: kyc.tutorUserId },
    {
      $set: {
        isVerified: decision === "approve",
        kycStatus: kyc.status,
      },
    },
    { new: true }
  );

  notifyUser({
    userId: kyc.tutorUserId,
    user: updatedTutor,
    type: decision === "approve" ? "kyc_approved" : "kyc_rejected",
    title:
      decision === "approve"
        ? "Congratulations — You are now a Verified Tutor!"
        : "KYC verification needs attention",
    message:
      decision === "approve"
        ? "Your identity verification is approved. Your Verified Tutor badge is now live on Seekshak.com."
        : `Your KYC submission was rejected: ${kyc.rejectionReason}. You can re-upload clearer documents anytime.`,
    link: decision === "approve" ? `/tutors/${kyc.tutorUserId}` : "/tutor/kyc",
    metadata: { kycId: kyc._id, status: kyc.status },
    ctaLabel: decision === "approve" ? "View Profile" : "Resubmit KYC",
  });

  res.status(200).json({
    success: true,
    message:
      decision === "approve"
        ? "Tutor KYC approved — Verified badge activated"
        : "Tutor KYC rejected — tutor notified",
    kyc: formatKycResponse(kyc),
    isVerified: Boolean(updatedTutor?.isVerified),
  });
});
