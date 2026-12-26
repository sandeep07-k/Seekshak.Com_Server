const express = require("express");
const router = express.Router();
const { requireAuth, requireRole } = require("../middleware/authMiddleware");
const requireAdminKey = require("../middleware/requireAdminKey");
const { uploadKycDocuments } = require("../middleware/upload");
const validate = require("../middleware/validate");
const { kycReviewSchema } = require("../utils/schemas");
const {
  submitKyc,
  getMyKyc,
  getMyKycDocument,
  adminListKyc,
  adminGetKycDocument,
  adminReviewKyc,
} = require("../controllers/kycController");

// Tutor endpoints
router.post(
  "/submit",
  requireAuth,
  requireRole("tutor"),
  uploadKycDocuments.fields([
    { name: "idFront", maxCount: 1 },
    { name: "idBack", maxCount: 1 },
    { name: "qualificationProof", maxCount: 1 },
  ]),
  submitKyc
);
router.get("/me", requireAuth, requireRole("tutor"), getMyKyc);
router.get("/me/documents/:docType", requireAuth, requireRole("tutor"), getMyKycDocument);

// Admin review endpoints (x-admin-key)
router.get("/admin/list", requireAdminKey, adminListKyc);
router.get("/admin/:tutorUserId/documents/:docType", requireAdminKey, adminGetKycDocument);
router.post(
  "/admin/:tutorUserId/review",
  requireAdminKey,
  validate(kycReviewSchema),
  adminReviewKyc
);

module.exports = router;
