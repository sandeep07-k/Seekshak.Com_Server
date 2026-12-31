const mongoose = require("mongoose");
const Post = require("../models/Post");
const User = require("../models/User");
const SavedPost = require("../models/SavedPost");
const Application = require("../models/Application");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const {
  formatDDMMYYYY,
  parsePagination,
  buildPaginationMeta,
  isValidCoordinatePair,
  escapeRegex,
} = require("../utils/helpers");
const { forwardGeocodeAddress } = require("../utils/mappls");

const getExpiryDays = () => parseInt(process.env.POST_EXPIRY_DAYS, 10) || 60;

// Throttle auto-expiry writes to avoid running updateMany on every read request
const EXPIRY_SWEEP_INTERVAL_MS = 10 * 60 * 1000;
let lastExpirySweepAt = 0;

const expireOldPosts = async () => {
  const now = Date.now();
  if (now - lastExpirySweepAt < EXPIRY_SWEEP_INTERVAL_MS) return;
  lastExpirySweepAt = now;
  try {
    await Post.updateMany(
      { status: "active", expiresAt: { $lt: new Date(now) } },
      { $set: { status: "expired" } }
    );
  } catch (err) {
    lastExpirySweepAt = 0;
    console.warn("Background post expiry sweep failed:", err.message);
  }
};

const normalizeMode = (mode) => {
  const m = String(mode || "offline").trim().toLowerCase();
  if (["online", "offline", "home", "both"].includes(m)) return m;
  return "offline";
};

const parseFeeAmount = (fee, feeAmount) => {
  if (feeAmount !== undefined && Number.isFinite(Number(feeAmount))) {
    return Math.max(0, Number(feeAmount));
  }
  if (typeof fee === "string") {
    const numeric = Number(fee.replace(/[^\d.]/g, ""));
    if (Number.isFinite(numeric)) return numeric;
  }
  return 0;
};

const findPostByIdOrCode = async (identifier) => {
  const trimmed = String(identifier || "").trim();
  if (mongoose.Types.ObjectId.isValid(trimmed)) {
    return Post.findById(trimmed);
  }
  if (/^\d+$/.test(trimmed)) {
    return Post.findOne({ tuitionCode: Number(trimmed) });
  }
  return null;
};

const ensureOwnership = (post, userId) => {
  if (!post) throw new AppError("Tuition post not found", 404);
  if (post.userId !== userId) {
    throw new AppError("You do not have permission to modify this post", 403);
  }
};

// Privacy: never expose exact GPS coordinates in public post responses.
// Coordinates stay stored privately in MongoDB for $geoNear matching & distanceInKm.
const sanitizePublicPost = (post) => {
  if (!post) return null;
  const obj = typeof post.toObject === "function" ? post.toObject() : { ...post };
  delete obj.latitude;
  delete obj.longitude;
  delete obj.location;
  delete obj.calculatedDistance;
  delete obj.__v;
  return obj;
};

// POST /api/posts  (Protected — student only)
const createPost = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  const {
    title,
    className,
    subject,
    subjects,
    educationBoard,
    fee,
    feeAmount,
    feeType,
    classSchedule,
    classTiming,
    gender,
    demoClassDate,
    modeOfClass,
    qualification,
    specialReq,
    latitude,
    longitude,
    sublocality,
    area,
    city,
    state,
    country,
  } = req.body;

  const mode = normalizeMode(modeOfClass);
  const hasCoords = latitude !== undefined && longitude !== undefined;
  let coordinates = [0, 0];
  let latVal;
  let lonVal;

  if (hasCoords) {
    if (!isValidCoordinatePair(latitude, longitude)) {
      throw new AppError("Invalid latitude or longitude coordinates", 400);
    }
    latVal = Number(latitude);
    lonVal = Number(longitude);
    coordinates = [lonVal, latVal];
  } else if (area || city || sublocality) {
    // Silent forward geocode when user types/edits Area, City, State without GPS coordinates
    const geo = await forwardGeocodeAddress({
      sublocality,
      area,
      city: city || user.city,
      state: state || user.state,
      country: country || user.country || "India",
    });
    if (geo) {
      latVal = geo.latitude;
      lonVal = geo.longitude;
      coordinates = [lonVal, latVal];
    } else if (mode !== "online" && user.location?.coordinates?.some((v) => v !== 0)) {
      coordinates = user.location.coordinates;
      lonVal = coordinates[0];
      latVal = coordinates[1];
    }
  } else if (mode !== "online" && user.location?.coordinates?.some((v) => v !== 0)) {
    coordinates = user.location.coordinates;
    lonVal = coordinates[0];
    latVal = coordinates[1];
  }

  const normalizedSubjects = Array.isArray(subjects)
    ? subjects.map((s) => String(s).trim()).filter(Boolean)
    : subject
    ? String(subject)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const computedTitle =
    title?.trim() ||
    [className, subject || normalizedSubjects.join(", ")].filter(Boolean).join(" — ") ||
    "Tuition Requirement";

  const expiresAt = new Date(Date.now() + getExpiryDays() * 24 * 60 * 60 * 1000);

  const newPost = await Post.create({
    userId: user.userId,
    author: user._id,
    title: computedTitle,
    className: className || "",
    subject: subject || normalizedSubjects.join(", "),
    subjects: normalizedSubjects,
    educationBoard: educationBoard || "",
    fee: fee !== undefined ? String(fee) : feeAmount ? String(feeAmount) : "",
    feeAmount: parseFeeAmount(fee, feeAmount),
    feeType: feeType || "monthly",
    classSchedule: classSchedule || "",
    classTiming: classTiming || "",
    gender: gender || "any",
    demoClassDate: demoClassDate || "",
    modeOfClass: mode,
    qualification: qualification || "",
    specialReq: specialReq || "",
    latitude: latVal,
    longitude: lonVal,
    sublocality: sublocality ?? user.sublocality ?? "",
    area: area ?? user.area ?? "",
    city: city ?? user.city ?? "",
    state: state ?? user.state ?? "",
    country: country ?? user.country ?? "",
    location: { type: "Point", coordinates },
    postedDate: formatDDMMYYYY(),
    expiresAt,
    status: "active",
  });

  res.status(201).json({
    success: true,
    message: "Tuition post created successfully",
    post: newPost,
  });
});

// GET /api/posts  &  GET /api/tuitions  (Public browse/search/filter)
const listPosts = asyncHandler(async (req, res) => {
  await expireOldPosts();

  const {
    q,
    subject,
    className,
    educationBoard,
    city,
    area,
    modeOfClass,
    gender,
    minFee,
    maxFee,
    status = "active",
    sort = "newest",
  } = req.query;

  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  const filter = {};
  if (status && ["active", "paused", "filled", "expired"].includes(String(status))) {
    filter.status = String(status);
    if (filter.status === "active") {
      filter.expiresAt = { $gt: new Date() };
    }
  }
  if (q) filter.$text = { $search: String(q).trim() };
  if (subject) {
    const rx = new RegExp(escapeRegex(String(subject).trim()), "i");
    filter.$or = [{ subject: rx }, { subjects: rx }];
  }
  if (className) filter.className = new RegExp(escapeRegex(String(className).trim()), "i");
  if (educationBoard) {
    filter.educationBoard = new RegExp(escapeRegex(String(educationBoard).trim()), "i");
  }
  if (city) filter.city = new RegExp(escapeRegex(String(city).trim()), "i");
  if (area) filter.area = new RegExp(escapeRegex(String(area).trim()), "i");
  if (modeOfClass && ["online", "offline", "home", "both"].includes(String(modeOfClass).toLowerCase())) {
    filter.modeOfClass = String(modeOfClass).toLowerCase();
  }
  if (gender && String(gender).toLowerCase() !== "any") {
    filter.gender = new RegExp(`^(${escapeRegex(String(gender).trim())}|any)$`, "i");
  }
  if (minFee !== undefined || maxFee !== undefined) {
    filter.feeAmount = {};
    if (minFee !== undefined && Number.isFinite(Number(minFee))) filter.feeAmount.$gte = Number(minFee);
    if (maxFee !== undefined && Number.isFinite(Number(maxFee))) filter.feeAmount.$lte = Number(maxFee);
    if (!Object.keys(filter.feeAmount).length) delete filter.feeAmount;
  }

  let sortObj = { createdAt: -1 };
  if (sort === "oldest") sortObj = { createdAt: 1 };
  else if (sort === "fee_high") sortObj = { feeAmount: -1, createdAt: -1 };
  else if (sort === "fee_low") sortObj = { feeAmount: 1, createdAt: -1 };

  const [posts, total] = await Promise.all([
    Post.find(filter)
      .populate("author", "userId name profileImage city area")
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .lean(),
    Post.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    posts: posts.map(sanitizePublicPost),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/tuitions/nearby-posts  (Public geospatial search for active tuition posts)
const getNearbyPosts = asyncHandler(async (req, res) => {
  const { lat, lon, radiusKm = 10, subject, className, modeOfClass } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 10, 50);

  if (lat === undefined || lon === undefined || !isValidCoordinatePair(lat, lon)) {
    throw new AppError("Valid latitude (lat) and longitude (lon) are required", 400);
  }

  await expireOldPosts();

  const latitude = Number(lat);
  const longitude = Number(lon);
  const maxDistance = Math.min(200, Math.max(1, Number(radiusKm) || 10)) * 1000;

  const query = { status: "active", expiresAt: { $gt: new Date() } };
  if (subject) {
    const rx = new RegExp(escapeRegex(String(subject).trim()), "i");
    query.$or = [{ subject: rx }, { subjects: rx }];
  }
  if (className) query.className = new RegExp(escapeRegex(String(className).trim()), "i");
  if (modeOfClass && ["online", "offline", "home", "both"].includes(String(modeOfClass).toLowerCase())) {
    query.modeOfClass = String(modeOfClass).toLowerCase();
  }

  const [result] = await Post.aggregate([
    {
      $geoNear: {
        near: { type: "Point", coordinates: [longitude, latitude] },
        distanceField: "calculatedDistance",
        spherical: true,
        maxDistance,
        query,
      },
    },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $addFields: {
              distanceInMeters: { $round: ["$calculatedDistance", 0] },
              distanceInKm: { $round: [{ $divide: ["$calculatedDistance", 1000] }, 2] },
            },
          },
        ],
        meta: [{ $count: "total" }],
      },
    },
  ]);

  const total = result?.meta?.[0]?.total || 0;
  const posts = (result?.items || []).map(sanitizePublicPost);

  res.status(200).json({
    success: true,
    posts,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/posts/my-posts  (Protected — authenticated student's own posts)
const getMyPosts = asyncHandler(async (req, res) => {
  await expireOldPosts();

  const { status } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 10, 50);

  const filter = { userId: req.user.userId };
  if (status && ["active", "paused", "filled", "expired"].includes(String(status))) {
    filter.status = String(status);
  }

  const [posts, total] = await Promise.all([
    Post.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Post.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    posts,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/posts/:identifier  (Public detail by Mongo _id or numeric tuitionCode)
const getPostById = asyncHandler(async (req, res) => {
  await expireOldPosts();

  const post = await findPostByIdOrCode(req.params.identifier);
  if (!post) throw new AppError("Tuition post not found", 404);

  await post.populate("author", "userId name profileImage city area");

  let isSaved = false;
  let myApplication = null;

  if (req.user) {
    const [saved, app] = await Promise.all([
      SavedPost.exists({ userId: req.user.userId, post: post._id }),
      Application.findOne({ post: post._id, tutorUserId: req.user.userId }).select(
        "status proposedFee message demoRequestedDate createdAt"
      ),
    ]);
    isSaved = Boolean(saved);
    myApplication = app || null;
  }

  res.status(200).json({
    success: true,
    post: sanitizePublicPost(post),
    viewer: { isSaved, myApplication },
  });
});

// PUT /api/posts/:postId  (Protected — owner only)
const updatePost = asyncHandler(async (req, res) => {
  const post = await findPostByIdOrCode(req.params.postId);
  ensureOwnership(post, req.user.userId);

  const editableFields = [
    "title",
    "className",
    "subject",
    "subjects",
    "educationBoard",
    "fee",
    "feeType",
    "classSchedule",
    "classTiming",
    "gender",
    "demoClassDate",
    "qualification",
    "specialReq",
    "sublocality",
    "area",
    "city",
    "state",
    "country",
  ];

  for (const field of editableFields) {
    if (req.body[field] !== undefined) {
      post[field] = req.body[field];
    }
  }

  if (req.body.modeOfClass !== undefined) {
    post.modeOfClass = normalizeMode(req.body.modeOfClass);
  }
  if (req.body.fee !== undefined || req.body.feeAmount !== undefined) {
    post.feeAmount = parseFeeAmount(req.body.fee ?? post.fee, req.body.feeAmount);
  }

  const addressChanged =
    req.body.sublocality !== undefined ||
    req.body.area !== undefined ||
    req.body.city !== undefined ||
    req.body.state !== undefined;

  if (req.body.latitude !== undefined && req.body.longitude !== undefined) {
    if (!isValidCoordinatePair(req.body.latitude, req.body.longitude)) {
      throw new AppError("Invalid latitude or longitude coordinates", 400);
    }
    post.latitude = Number(req.body.latitude);
    post.longitude = Number(req.body.longitude);
    post.location = {
      type: "Point",
      coordinates: [post.longitude, post.latitude],
    };
  } else if (addressChanged && (post.area || post.city || post.sublocality)) {
    const geo = await forwardGeocodeAddress({
      sublocality: post.sublocality,
      area: post.area,
      city: post.city,
      state: post.state,
      country: post.country || "India",
    });
    if (geo) {
      post.latitude = geo.latitude;
      post.longitude = geo.longitude;
      post.location = {
        type: "Point",
        coordinates: [geo.longitude, geo.latitude],
      };
    }
  }

  await post.save();

  res.status(200).json({
    success: true,
    message: "Post updated successfully",
    post,
    data: post,
  });
});

// PATCH /api/posts/:postId/status  (Protected — owner only)
const updatePostStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!["active", "paused", "filled"].includes(status)) {
    throw new AppError("Status must be 'active', 'paused', or 'filled'", 400);
  }

  const post = await findPostByIdOrCode(req.params.postId);
  ensureOwnership(post, req.user.userId);

  post.status = status;
  if (status === "active") {
    post.postedDate = formatDDMMYYYY();
    post.expiresAt = new Date(Date.now() + getExpiryDays() * 24 * 60 * 60 * 1000);
  }

  await post.save();

  let warning;
  if (["filled", "paused"].includes(status)) {
    const unfinishedUnlocked = await Application.countDocuments({
      post: post._id,
      contactUnlocked: true,
      "demo.status": { $in: ["none", "cancelled"] },
    });
    if (unfinishedUnlocked > 0) {
      warning = `${unfinishedUnlocked} unlocked match(es) have not completed a demo yet. If cancelled before contact, the tutor may report it for a replacement unlock.`;
    }
  }

  res.status(200).json({
    success: true,
    message: `Post status updated to ${status}`,
    post,
    ...(warning ? { warning } : {}),
  });
});

// POST /api/posts/reactivate-post/:postId
const reactivatePost = asyncHandler(async (req, res) => {
  req.body = { status: "active" };
  return updatePostStatus(req, res);
});

// POST /api/posts/mark-filled/:postId
const markPostFilled = asyncHandler(async (req, res) => {
  req.body = { status: "filled" };
  return updatePostStatus(req, res);
});

// DELETE /api/posts/:postId  (Protected — owner only)
const deletePost = asyncHandler(async (req, res) => {
  const post = await findPostByIdOrCode(req.params.postId);
  ensureOwnership(post, req.user.userId);

  // Protect payment, dispute & demo audit records — never hard-delete a post with unlocked matches
  const hasUnlockedMatches = await Application.exists({ post: post._id, contactUnlocked: true });
  if (hasUnlockedMatches) {
    throw new AppError(
      "Cannot delete a post that has unlocked matches. Please mark it as 'filled' or 'paused' instead.",
      409
    );
  }

  await Promise.all([
    Post.deleteOne({ _id: post._id }),
    SavedPost.deleteMany({ post: post._id }),
    Application.deleteMany({ post: post._id }),
  ]);

  res.status(200).json({
    success: true,
    message: "Post deleted successfully",
  });
});

module.exports = {
  createPost,
  listPosts,
  getNearbyPosts,
  getMyPosts,
  getPostById,
  updatePost,
  updatePostStatus,
  reactivatePost,
  markPostFilled,
  deletePost,
};
