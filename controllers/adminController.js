const User = require("../models/User");
const Post = require("../models/Post");
const Application = require("../models/Application");
const Payment = require("../models/Payment");
const TutorKyc = require("../models/TutorKyc");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const {
  sanitizeUser,
  parsePagination,
  buildPaginationMeta,
  escapeRegex,
} = require("../utils/helpers");

// GET /api/admin/overview
exports.getOverview = asyncHandler(async (req, res) => {
  const [
    totalUsers,
    studentCount,
    tutorCount,
    verifiedTutorCount,
    suspendedUserCount,
    totalPosts,
    activePosts,
    filledPosts,
    pausedPosts,
    expiredPosts,
    totalApplications,
    acceptedMatches,
    unlockedMatches,
    confirmedDemos,
    completedDemos,
    pendingKycCount,
    openDisputesCount,
    revenueStats,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ role: "student" }),
    User.countDocuments({ role: "tutor" }),
    User.countDocuments({ role: "tutor", isVerified: true }),
    User.countDocuments({ isActive: false }),
    Post.countDocuments({}),
    Post.countDocuments({ status: "active" }),
    Post.countDocuments({ status: "filled" }),
    Post.countDocuments({ status: "paused" }),
    Post.countDocuments({ status: "expired" }),
    Application.countDocuments({ status: { $ne: "withdrawn" } }),
    Application.countDocuments({ status: "accepted" }),
    Application.countDocuments({ contactUnlocked: true }),
    Application.countDocuments({ "demo.status": "confirmed" }),
    Application.countDocuments({ "demo.status": "completed" }),
    TutorKyc.countDocuments({ status: "pending" }),
    Application.countDocuments({ "dispute.status": "open" }),
    Payment.aggregate([
      { $match: { status: "paid" } },
      {
        $group: {
          _id: "$provider",
          count: { $sum: 1 },
          totalPaise: { $sum: "$amountInPaise" },
        },
      },
    ]),
  ]);

  let totalRevenueInPaise = 0;
  let paidUnlocks = 0;
  let freePromoUnlocks = 0;
  let replacementUnlocks = 0;

  for (const row of revenueStats) {
    totalRevenueInPaise += row.totalPaise || 0;
    if (row._id === "free_promo") freePromoUnlocks += row.count;
    else if (row._id === "replacement") replacementUnlocks += row.count;
    else paidUnlocks += row.count;
  }

  res.status(200).json({
    success: true,
    overview: {
      users: {
        total: totalUsers,
        students: studentCount,
        tutors: tutorCount,
        verifiedTutors: verifiedTutorCount,
        suspended: suspendedUserCount,
      },
      posts: {
        total: totalPosts,
        active: activePosts,
        filled: filledPosts,
        paused: pausedPosts,
        expired: expiredPosts,
      },
      matches: {
        totalApplications,
        acceptedMatches,
        unlockedMatches,
        confirmedDemos,
        completedDemos,
      },
      actionQueue: {
        pendingKycCount,
        openDisputesCount,
      },
      revenue: {
        currency: "INR",
        totalRevenueInPaise,
        totalRevenueInr: Number((totalRevenueInPaise / 100).toFixed(2)),
        paidUnlocks,
        freePromoUnlocks,
        replacementUnlocks,
      },
    },
  });
});

// GET /api/admin/users
exports.listUsers = asyncHandler(async (req, res) => {
  const { role, isVerified, isActive, kycStatus, q } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 100);

  const filter = {};
  if (role && ["student", "tutor"].includes(String(role))) filter.role = String(role);
  if (isVerified === "true" || isVerified === "false") filter.isVerified = isVerified === "true";
  if (isActive === "true" || isActive === "false") filter.isActive = isActive === "true";
  if (kycStatus && ["none", "pending", "approved", "rejected"].includes(String(kycStatus))) {
    filter.kycStatus = String(kycStatus);
  }
  if (q) {
    const rx = new RegExp(escapeRegex(String(q).trim()), "i");
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { userId: rx }, { city: rx }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    users: users.map(sanitizeUser),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// PATCH /api/admin/users/:userId/status
exports.updateUserStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body;
  const user = await User.findOneAndUpdate(
    { userId: req.params.userId },
    { $set: { isActive } },
    { new: true }
  );
  if (!user) throw new AppError("User not found", 404);

  res.status(200).json({
    success: true,
    message: isActive ? "User account reactivated" : "User account suspended",
    user: sanitizeUser(user),
  });
});

// GET /api/admin/posts
exports.listPosts = asyncHandler(async (req, res) => {
  const { status, city, userId, q } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 100);

  const filter = {};
  if (status && ["active", "paused", "filled", "expired"].includes(String(status))) {
    filter.status = String(status);
  }
  if (city) filter.city = new RegExp(escapeRegex(String(city).trim()), "i");
  if (userId) filter.userId = String(userId).trim();
  if (q) {
    const rx = new RegExp(escapeRegex(String(q).trim()), "i");
    const numeric = /^\d+$/.test(String(q).trim()) ? [{ tuitionCode: Number(q) }] : [];
    filter.$or = [{ title: rx }, { subject: rx }, { className: rx }, { city: rx }, ...numeric];
  }

  const [posts, total] = await Promise.all([
    Post.find(filter)
      .populate("author", "userId name email phone city")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Post.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    posts,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// PATCH /api/admin/posts/:postId/status
exports.updatePostStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const post = await Post.findByIdAndUpdate(
    req.params.postId,
    { $set: { status } },
    { new: true }
  );
  if (!post) throw new AppError("Post not found", 404);

  res.status(200).json({
    success: true,
    message: `Post status updated to ${status}`,
    post,
  });
});

// GET /api/admin/payments
exports.listPayments = asyncHandler(async (req, res) => {
  const { status, provider, payerUserId } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 100);

  const filter = {};
  if (status && ["created", "paid", "failed", "refunded"].includes(String(status))) {
    filter.status = String(status);
  }
  if (provider && ["razorpay", "mock", "free_promo", "replacement"].includes(String(provider))) {
    filter.provider = String(provider);
  }
  if (payerUserId) filter.payerUserId = String(payerUserId).trim();

  const [payments, total, paidAgg] = await Promise.all([
    Payment.find(filter)
      .populate("payer", "userId name email phone")
      .populate("post", "tuitionCode title subject city")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
    Payment.aggregate([
      { $match: { ...filter, status: "paid" } },
      { $group: { _id: null, totalPaise: { $sum: "$amountInPaise" } } },
    ]),
  ]);

  const matchedRevenueInPaise = paidAgg[0]?.totalPaise || 0;

  res.status(200).json({
    success: true,
    summary: {
      matchedRevenueInPaise,
      matchedRevenueInr: Number((matchedRevenueInPaise / 100).toFixed(2)),
    },
    payments,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/admin/disputes
exports.listDisputes = asyncHandler(async (req, res) => {
  const { status = "open" } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 100);

  const filter = { "dispute.status": { $ne: "none" } };
  if (status && ["open", "resolved_replacement", "rejected"].includes(String(status))) {
    filter["dispute.status"] = String(status);
  } else if (status === "all") {
    filter["dispute.status"] = { $in: ["open", "resolved_replacement", "rejected"] };
  }

  const [disputes, total] = await Promise.all([
    Application.find(filter)
      .populate("post", "tuitionCode title subject city status")
      .populate("student", "userId name email phone")
      .populate("tutor", "userId name email phone freeUnlockReplacements")
      .populate("unlockPayment", "provider amountInPaise status paidAt razorpayPaymentId")
      .sort({ "dispute.reportedAt": -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit),
    Application.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    disputes,
    pagination: buildPaginationMeta(total, page, limit),
  });
});
