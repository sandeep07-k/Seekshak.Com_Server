const mongoose = require("mongoose");
const Post = require("../models/Post");
const SavedPost = require("../models/SavedPost");
const User = require("../models/User");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { parsePagination, buildPaginationMeta } = require("../utils/helpers");

const findPost = async (identifier) => {
  const trimmed = String(identifier || "").trim();
  if (mongoose.Types.ObjectId.isValid(trimmed)) return Post.findById(trimmed);
  if (/^\d+$/.test(trimmed)) return Post.findOne({ tuitionCode: Number(trimmed) });
  return null;
};

// GET /api/saved
exports.getSavedPosts = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  const [savedItems, total] = await Promise.all([
    SavedPost.find({ userId: req.user.userId })
      .populate({
        path: "post",
        populate: { path: "author", select: "userId name profileImage city area" },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    SavedPost.countDocuments({ userId: req.user.userId }),
  ]);

  const posts = savedItems.filter((item) => item.post).map((item) => item.post);

  res.status(200).json({
    success: true,
    posts,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// POST /api/saved/:postId
exports.savePost = asyncHandler(async (req, res) => {
  const post = await findPost(req.params.postId);
  if (!post) throw new AppError("Tuition post not found", 404);

  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  await SavedPost.findOneAndUpdate(
    { userId: user.userId, post: post._id },
    { $setOnInsert: { user: user._id, userId: user.userId, post: post._id } },
    { upsert: true, new: true }
  );

  res.status(200).json({
    success: true,
    message: "Post saved to bookmarks",
  });
});

// DELETE /api/saved/:postId
exports.unsavePost = asyncHandler(async (req, res) => {
  const post = await findPost(req.params.postId);
  if (!post) throw new AppError("Tuition post not found", 404);

  await SavedPost.deleteOne({ userId: req.user.userId, post: post._id });

  res.status(200).json({
    success: true,
    message: "Post removed from bookmarks",
  });
});
