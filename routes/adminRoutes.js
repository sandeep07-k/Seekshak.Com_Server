const express = require("express");
const router = express.Router();
const requireAdminKey = require("../middleware/requireAdminKey");
const validate = require("../middleware/validate");
const { adminUserStatusSchema, adminPostStatusSchema } = require("../utils/schemas");
const {
  getOverview,
  listUsers,
  updateUserStatus,
  listPosts,
  updatePostStatus,
  listPayments,
  listDisputes,
} = require("../controllers/adminController");

// Every admin route requires timing-safe x-admin-key matching ADMIN_API_KEY
router.use(requireAdminKey);

router.get("/overview", getOverview);
router.get("/users", listUsers);
router.patch("/users/:userId/status", validate(adminUserStatusSchema), updateUserStatus);
router.get("/posts", listPosts);
router.patch("/posts/:postId/status", validate(adminPostStatusSchema), updatePostStatus);
router.get("/payments", listPayments);
router.get("/disputes", listDisputes);

module.exports = router;
