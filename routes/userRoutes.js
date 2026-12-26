const express = require("express");
const router = express.Router();
const { requireAuth, requireRole } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { updateProfileSchema, reviewSchema } = require("../utils/schemas");
const {
  getProfile,
  updateProfile,
  deleteMyAccount,
  listTutors,
  getTutorById,
  getTutorReviews,
  upsertTutorReview,
} = require("../controllers/userController");

// Authenticated user's own profile
router.get("/profile", requireAuth, getProfile);
router.put("/update", requireAuth, validate(updateProfileSchema), updateProfile);
router.delete("/me", requireAuth, deleteMyAccount);

// Public tutor directory & reviews (for Seekshak.com website)
router.get("/tutors", listTutors);
router.get("/tutors/:userId", getTutorById);
router.get("/tutors/:userId/reviews", getTutorReviews);
router.post(
  "/tutors/:userId/reviews",
  requireAuth,
  requireRole("student"),
  validate(reviewSchema),
  upsertTutorReview
);

module.exports = router;
