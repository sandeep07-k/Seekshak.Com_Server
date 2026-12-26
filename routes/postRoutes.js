const express = require("express");
const router = express.Router();
const { requireAuth, optionalAuth, requireRole } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { createPostSchema, updatePostStatusSchema } = require("../utils/schemas");
const {
  createPost,
  listPosts,
  getMyPosts,
  getPostById,
  updatePost,
  updatePostStatus,
  reactivatePost,
  markPostFilled,
  deletePost,
} = require("../controllers/tuitionController");

// Public browse/search
router.get("/", listPosts);

// Authenticated student's own posts (must be defined BEFORE /:identifier)
router.get("/my-posts", requireAuth, getMyPosts);

// Create post (student only)
router.post("/", requireAuth, requireRole("student"), validate(createPostSchema), createPost);

// Legacy aliases with strict auth + ownership checks
router.post("/reactivate-post/:postId", requireAuth, reactivatePost);
router.post("/mark-filled/:postId", requireAuth, markPostFilled);
router.put("/update-post/:postId", requireAuth, validate(createPostSchema.partial()), updatePost);
router.delete("/delete-post/:postId", requireAuth, deletePost);

// RESTful detail & mutations
router.get("/:identifier", optionalAuth, getPostById);
router.put("/:postId", requireAuth, validate(createPostSchema.partial()), updatePost);
router.patch("/:postId/status", requireAuth, validate(updatePostStatusSchema), updatePostStatus);
router.delete("/:postId", requireAuth, deletePost);

module.exports = router;
