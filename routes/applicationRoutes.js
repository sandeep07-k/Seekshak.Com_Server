const express = require("express");
const router = express.Router();
const { requireAuth, requireRole } = require("../middleware/authMiddleware");
const requireAdminKey = require("../middleware/requireAdminKey");
const validate = require("../middleware/validate");
const {
  applyPostSchema,
  updateApplicationStatusSchema,
  verifyUnlockPaymentSchema,
  proposeDemoSchema,
  cancelDemoSchema,
  reportMatchSchema,
  resolveDisputeSchema,
} = require("../utils/schemas");
const {
  applyToPost,
  getMyApplications,
  getApplicationById,
  withdrawApplication,
  getPostApplications,
  updateApplicationStatus,
  proposeDemo,
  confirmDemo,
  completeDemo,
  cancelDemo,
  reportBadMatch,
  resolveDispute,
} = require("../controllers/applicationController");
const {
  createUnlockOrder,
  verifyUnlockPayment,
} = require("../controllers/paymentController");

// Tutor endpoints (apply is FREE)
router.post(
  "/posts/:postId/apply",
  requireAuth,
  requireRole("tutor"),
  validate(applyPostSchema),
  applyToPost
);
router.get("/my-applications", requireAuth, requireRole("tutor"), getMyApplications);

// Student (post owner) endpoints
router.get("/posts/:postId", requireAuth, requireRole("student"), getPostApplications);

// Direct Pay-Per-Unlock (tutor unlocks accepted match contact)
router.post(
  "/:applicationId/unlock/order",
  requireAuth,
  requireRole("tutor"),
  createUnlockOrder
);
router.post(
  "/:applicationId/unlock/verify",
  requireAuth,
  requireRole("tutor"),
  validate(verifyUnlockPaymentSchema),
  verifyUnlockPayment
);

// Demo scheduling & mutual confirmation (student OR tutor after contact unlock)
router.post(
  "/:applicationId/demo/propose",
  requireAuth,
  validate(proposeDemoSchema),
  proposeDemo
);
router.post("/:applicationId/demo/confirm", requireAuth, confirmDemo);
router.post("/:applicationId/demo/complete", requireAuth, completeDemo);
router.post(
  "/:applicationId/demo/cancel",
  requireAuth,
  validate(cancelDemoSchema),
  cancelDemo
);

// Bad-lead / unreachable-student dispute & replacement unlock resolution
router.post(
  "/:applicationId/report",
  requireAuth,
  requireRole("tutor"),
  validate(reportMatchSchema),
  reportBadMatch
);
router.post(
  "/:applicationId/dispute/resolve",
  requireAdminKey,
  validate(resolveDisputeSchema),
  resolveDispute
);

// Application detail, status updates, and withdrawal
router.get("/:applicationId", requireAuth, getApplicationById);
router.patch(
  "/:applicationId/status",
  requireAuth,
  requireRole("student"),
  validate(updateApplicationStatusSchema),
  updateApplicationStatus
);
router.delete("/:applicationId", requireAuth, requireRole("tutor"), withdrawApplication);

module.exports = router;
