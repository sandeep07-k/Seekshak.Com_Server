const express = require("express");
const router = express.Router();
const { requireAuth } = require("../middleware/authMiddleware");
const { getSavedPosts, savePost, unsavePost } = require("../controllers/savedPostController");

router.get("/", requireAuth, getSavedPosts);
router.post("/:postId", requireAuth, savePost);
router.delete("/:postId", requireAuth, unsavePost);

module.exports = router;
