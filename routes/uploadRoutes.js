const express = require("express");
const router = express.Router();

const User = require("../models/User");
const { requireAuth } = require("../middleware/authMiddleware");
const { uploadProfileImage } = require("../middleware/upload");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { uploadPublicProfileImage, deletePublicProfileImage } = require("../utils/storage");

// POST /api/image/upload-profile  (Protected — Cloudinary with local fallback)
router.post(
  "/upload-profile",
  requireAuth,
  uploadProfileImage.single("profileImage"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError("Please upload an image file under field name 'profileImage'", 400);
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      await deletePublicProfileImage({ url: req.file.filename, publicId: "" });
      throw new AppError("User not found", 404);
    }

    const previousImage = user.profileImage;
    const previousPublicId = user.profileImagePublicId;

    const uploaded = await uploadPublicProfileImage({
      file: req.file,
      userId: user.userId,
      req,
    });

    user.profileImage = uploaded.url;
    user.profileImagePublicId = uploaded.publicId;
    await user.save();

    if (previousImage || previousPublicId) {
      await deletePublicProfileImage({ url: previousImage, publicId: previousPublicId });
    }

    res.status(200).json({
      success: true,
      message: "Profile image uploaded successfully",
      provider: uploaded.provider,
      imageUrl: uploaded.url,
    });
  })
);

const removeProfileHandler = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  if (!user.profileImage && !user.profileImagePublicId) {
    throw new AppError("No profile image to remove", 400);
  }

  const previousImage = user.profileImage;
  const previousPublicId = user.profileImagePublicId;
  user.profileImage = "";
  user.profileImagePublicId = "";
  await user.save();

  await deletePublicProfileImage({ url: previousImage, publicId: previousPublicId });

  res.status(200).json({
    success: true,
    message: "Profile image removed successfully",
  });
});

// Support both DELETE and POST (legacy alias)
router.delete("/remove-profile", requireAuth, removeProfileHandler);
router.post("/remove-profile", requireAuth, removeProfileHandler);

module.exports = router;
