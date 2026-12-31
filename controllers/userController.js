const User = require("../models/User");
const Review = require("../models/Review");
const Post = require("../models/Post");
const Application = require("../models/Application");
const Payment = require("../models/Payment");
const SavedPost = require("../models/SavedPost");
const Notification = require("../models/Notification");
const Location = require("../models/Location");
const TutorKyc = require("../models/TutorKyc");
const Otp = require("../models/Otp");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const {
  normalizePhone,
  sanitizeUser,
  sanitizePublicTutor,
  parsePagination,
  buildPaginationMeta,
  isValidCoordinatePair,
  escapeRegex,
  clearAuthCookie,
} = require("../utils/helpers");
const { notifyUser } = require("../utils/notify");
const { deletePublicProfileImage, deletePrivateKycDocument } = require("../utils/storage");
const { forwardGeocodeAddress } = require("../utils/mappls");

const recalculateTutorRating = async (tutorObjectId) => {
  const stats = await Review.aggregate([
    { $match: { tutor: tutorObjectId } },
    {
      $group: {
        _id: "$tutor",
        avgRating: { $avg: "$rating" },
        count: { $sum: 1 },
      },
    },
  ]);

  const ratingAvg = stats.length ? Number(stats[0].avgRating.toFixed(2)) : 0;
  const ratingCount = stats.length ? stats[0].count : 0;

  await User.findByIdAndUpdate(tutorObjectId, {
    $set: {
      "tutorProfile.ratingAvg": ratingAvg,
      "tutorProfile.ratingCount": ratingCount,
    },
  });

  return { ratingAvg, ratingCount };
};

// GET /api/user/profile  (Protected)
exports.getProfile = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  res.status(200).json({
    success: true,
    user: sanitizeUser(user),
    // Top-level convenience fields kept for compatibility
    userId: user.userId,
    name: user.name,
    role: user.role,
    phone: user.phone || "",
    email: user.email || "",
    profileImage: user.profileImage || "",
  });
});

// PUT /api/user/update  (Protected — updates ONLY authenticated user)
exports.updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  const {
    name,
    email,
    phone,
    sublocality,
    area,
    city,
    state,
    country,
    approxArea,
    latitude,
    longitude,
    studentProfile,
    tutorProfile,
  } = req.body;

  if (name !== undefined) user.name = name.trim();
  if (email !== undefined) {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail && normalizedEmail !== user.email) {
      const taken = await User.exists({ email: normalizedEmail, _id: { $ne: user._id } });
      if (taken) throw new AppError("Email is already in use", 409);
      user.email = normalizedEmail;
      user.emailVerified = false;
    }
  }
  if (phone !== undefined) {
    const normalizedPhone = normalizePhone(phone);
    if (normalizedPhone && normalizedPhone !== user.phone) {
      const taken = await User.exists({ phone: normalizedPhone, _id: { $ne: user._id } });
      if (taken) throw new AppError("Phone number is already in use", 409);
      user.phone = normalizedPhone;
      user.phoneVerified = false;
    }
  }

  if (sublocality !== undefined) user.sublocality = sublocality.trim();
  if (area !== undefined) user.area = area.trim();
  if (city !== undefined) user.city = city.trim();
  if (state !== undefined) user.state = state.trim();
  if (country !== undefined) user.country = country.trim();
  if (approxArea !== undefined) user.approxArea = approxArea.trim();

  const addressChanged =
    sublocality !== undefined ||
    area !== undefined ||
    city !== undefined ||
    state !== undefined;

  if (latitude !== undefined && longitude !== undefined) {
    if (!isValidCoordinatePair(latitude, longitude)) {
      throw new AppError("Invalid latitude or longitude coordinates", 400);
    }
    user.location = {
      type: "Point",
      coordinates: [Number(longitude), Number(latitude)],
    };
  } else if (addressChanged && (user.area || user.city || user.sublocality)) {
    const geo = await forwardGeocodeAddress({
      sublocality: user.sublocality,
      area: user.area,
      city: user.city,
      state: user.state,
      country: user.country || "India",
    });
    if (geo) {
      user.location = {
        type: "Point",
        coordinates: [geo.longitude, geo.latitude],
      };
      user.approxArea = [user.sublocality, user.area, user.city].filter(Boolean).join(", ");
      await Location.findOneAndUpdate(
        { userId: user.userId },
        {
          $set: {
            user: user._id,
            userId: user.userId,
            location: user.location,
            sublocality: user.sublocality,
            area: user.area,
            city: user.city,
            state: user.state,
            country: user.country || "India",
          },
        },
        { upsert: true, new: true }
      );
    }
  }

  if (user.role === "student" && studentProfile && typeof studentProfile === "object") {
    const allowed = [
      "gradeClass",
      "educationBoard",
      "schoolName",
      "preferredSubjects",
      "preferredMode",
      "learningGoals",
    ];
    for (const key of allowed) {
      if (studentProfile[key] !== undefined) {
        user.studentProfile[key] = studentProfile[key];
      }
    }
  }

  if (user.role === "tutor" && tutorProfile && typeof tutorProfile === "object") {
    const allowed = [
      "headline",
      "bio",
      "subjects",
      "classesTaught",
      "educationBoards",
      "qualifications",
      "experienceYears",
      "hourlyFee",
      "monthlyFee",
      "teachingMode",
      "gender",
      "languages",
      "availability",
      "isAvailable",
    ];
    for (const key of allowed) {
      if (tutorProfile[key] !== undefined) {
        user.tutorProfile[key] = tutorProfile[key];
      }
    }
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: "Profile updated successfully",
    user: sanitizeUser(user),
  });
});

// GET /api/user/tutors  (Public searchable tutor directory for Seekshak.com)
exports.listTutors = asyncHandler(async (req, res) => {
  const {
    q,
    subject,
    classLevel,
    board,
    city,
    mode,
    gender,
    minFee,
    maxFee,
    verifiedOnly,
    lat,
    lon,
    radiusKm = 15,
    sort = "newest",
  } = req.query;

  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  const filter = {
    role: "tutor",
    isActive: true,
    "tutorProfile.isAvailable": { $ne: false },
  };

  if (verifiedOnly === "true") {
    filter.isVerified = true;
  }

  if (q) filter.$text = { $search: String(q).trim() };
  if (subject) {
    filter["tutorProfile.subjects"] = new RegExp(escapeRegex(String(subject).trim()), "i");
  }
  if (classLevel) {
    filter["tutorProfile.classesTaught"] = new RegExp(escapeRegex(String(classLevel).trim()), "i");
  }
  if (board) {
    filter["tutorProfile.educationBoards"] = new RegExp(escapeRegex(String(board).trim()), "i");
  }
  if (city) {
    filter.city = new RegExp(escapeRegex(String(city).trim()), "i");
  }
  if (mode && ["online", "offline", "both"].includes(String(mode).toLowerCase())) {
    const m = String(mode).toLowerCase();
    filter["tutorProfile.teachingMode"] = m === "both" ? { $in: ["online", "offline", "both"] } : { $in: [m, "both"] };
  }
  if (gender && ["male", "female", "other"].includes(String(gender).toLowerCase())) {
    filter["tutorProfile.gender"] = String(gender).toLowerCase();
  }
  if (minFee !== undefined || maxFee !== undefined) {
    const feeRange = {};
    if (minFee !== undefined && Number.isFinite(Number(minFee))) feeRange.$gte = Number(minFee);
    if (maxFee !== undefined && Number.isFinite(Number(maxFee))) feeRange.$lte = Number(maxFee);
    if (Object.keys(feeRange).length) {
      filter.$or = [
        { "tutorProfile.monthlyFee": feeRange },
        { "tutorProfile.hourlyFee": feeRange },
      ];
    }
  }

  // Geo search mode
  if (lat !== undefined && lon !== undefined) {
    if (!isValidCoordinatePair(lat, lon)) {
      throw new AppError("Invalid latitude or longitude coordinates", 400);
    }
    const maxDistanceMeters = Math.min(200, Math.max(1, Number(radiusKm) || 15)) * 1000;
    const basePipeline = [
      {
        $geoNear: {
          near: { type: "Point", coordinates: [Number(lon), Number(lat)] },
          distanceField: "distanceMeters",
          spherical: true,
          maxDistance: maxDistanceMeters,
          query: filter,
        },
      },
    ];

    const [result] = await User.aggregate([
      ...basePipeline,
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            {
              $addFields: {
                distanceInKm: { $round: [{ $divide: ["$distanceMeters", 1000] }, 2] },
              },
            },
          ],
          meta: [{ $count: "total" }],
        },
      },
    ]);

    const total = result?.meta?.[0]?.total || 0;
    const tutors = (result?.items || []).map((t) => ({
      ...sanitizePublicTutor(t),
      distanceInKm: t.distanceInKm,
    }));

    return res.status(200).json({
      success: true,
      tutors,
      pagination: buildPaginationMeta(total, page, limit),
    });
  }

  let sortObj = { isVerified: -1, createdAt: -1 };
  if (sort === "rating") sortObj = { isVerified: -1, "tutorProfile.ratingAvg": -1, "tutorProfile.ratingCount": -1 };
  else if (sort === "experience") sortObj = { isVerified: -1, "tutorProfile.experienceYears": -1 };
  else if (sort === "fee_low") sortObj = { "tutorProfile.monthlyFee": 1, "tutorProfile.hourlyFee": 1 };
  else if (sort === "fee_high") sortObj = { "tutorProfile.monthlyFee": -1, "tutorProfile.hourlyFee": -1 };

  const [tutors, total] = await Promise.all([
    User.find(filter).sort(sortObj).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    tutors: tutors.map(sanitizePublicTutor),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/user/tutors/:userId  (Public tutor profile)
exports.getTutorById = asyncHandler(async (req, res) => {
  const tutor = await User.findOne({
    userId: req.params.userId,
    role: "tutor",
    isActive: true,
  });
  if (!tutor) throw new AppError("Tutor not found", 404);

  const recentReviews = await Review.find({ tutor: tutor._id })
    .populate("student", "userId name profileImage")
    .sort({ createdAt: -1 })
    .limit(5);

  res.status(200).json({
    success: true,
    tutor: sanitizePublicTutor(tutor),
    reviews: recentReviews,
  });
});

// GET /api/user/tutors/:userId/reviews  (Public paginated reviews)
exports.getTutorReviews = asyncHandler(async (req, res) => {
  const tutor = await User.findOne({ userId: req.params.userId, role: "tutor" });
  if (!tutor) throw new AppError("Tutor not found", 404);

  const { page, limit, skip } = parsePagination(req.query, 10, 50);
  const [reviews, total] = await Promise.all([
    Review.find({ tutor: tutor._id })
      .populate("student", "userId name profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Review.countDocuments({ tutor: tutor._id }),
  ]);

  res.status(200).json({
    success: true,
    ratingAvg: tutor.tutorProfile?.ratingAvg || 0,
    ratingCount: tutor.tutorProfile?.ratingCount || 0,
    reviews,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// POST /api/user/tutors/:userId/reviews  (Protected — student only)
exports.upsertTutorReview = asyncHandler(async (req, res) => {
  const { rating, comment = "", postId } = req.body;
  const tutor = await User.findOne({ userId: req.params.userId, role: "tutor", isActive: true });
  if (!tutor) throw new AppError("Tutor not found", 404);

  const student = await User.findOne({ userId: req.user.userId });
  if (!student) throw new AppError("Student account not found", 404);

  const review = await Review.findOneAndUpdate(
    { tutor: tutor._id, student: student._id },
    {
      $set: {
        tutorUserId: tutor.userId,
        studentUserId: student.userId,
        rating,
        comment: comment.trim(),
        ...(postId ? { post: postId } : {}),
      },
    },
    { upsert: true, new: true, runValidators: true }
  );

  const stats = await recalculateTutorRating(tutor._id);

  notifyUser({
    userId: tutor.userId,
    user: tutor,
    type: "review_received",
    title: "New student review",
    message: `${student.name || "A student"} rated you ${rating}/5 stars${comment ? `: "${comment.trim().slice(0, 100)}"` : "."}`,
    link: `/tutors/${tutor.userId}`,
    metadata: { tutorUserId: tutor.userId, rating },
  });

  res.status(200).json({
    success: true,
    message: "Review saved successfully",
    review,
    ratingSummary: stats,
  });
});

// DELETE /api/user/me  (Protected — safely delete or anonymize own account)
exports.deleteMyAccount = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  const hasUnlockedOrPaidRecords = Boolean(
    (await Payment.exists({ payerUserId: user.userId, status: "paid" })) ||
      (await Application.exists({
        $or: [{ studentUserId: user.userId }, { tutorUserId: user.userId }],
        contactUnlocked: true,
      }))
  );

  // Clean up personal files & ephemeral data
  if (user.profileImage || user.profileImagePublicId) {
    await deletePublicProfileImage({
      url: user.profileImage,
      publicId: user.profileImagePublicId,
    });
  }

  const kyc = await TutorKyc.findOne({ tutorUserId: user.userId });
  if (kyc) {
    await Promise.all((kyc.documents || []).map((d) => deletePrivateKycDocument(d)));
    await TutorKyc.deleteOne({ _id: kyc._id });
  }

  await Promise.all([
    SavedPost.deleteMany({ userId: user.userId }),
    Notification.deleteMany({ recipientUserId: user.userId }),
    Location.deleteMany({ userId: user.userId }),
    ...(user.email ? [Otp.deleteMany({ email: user.email })] : []),
  ]);

  if (hasUnlockedOrPaidRecords) {
    // Preserve financial/dispute audit trail while anonymizing PII and locking login
    user.name = "Deleted User";
    user.email = undefined;
    user.phone = undefined;
    user.firebaseUid = undefined;
    user.passwordHash = undefined;
    user.profileImage = "";
    user.profileImagePublicId = "";
    user.isActive = false;
    user.isVerified = false;
    user.kycStatus = "none";
    await user.save();

    await Post.updateMany({ userId: user.userId, status: "active" }, { $set: { status: "paused" } });
    clearAuthCookie(res);
    return res.status(200).json({
      success: true,
      anonymized: true,
      message: "Account deleted and personal details removed (payment history retained for audit).",
    });
  }

  await Promise.all([
    Post.deleteMany({ userId: user.userId }),
    Application.deleteMany({
      $or: [{ studentUserId: user.userId }, { tutorUserId: user.userId }],
    }),
    Review.deleteMany({
      $or: [{ studentUserId: user.userId }, { tutorUserId: user.userId }],
    }),
    User.deleteOne({ _id: user._id }),
  ]);

  clearAuthCookie(res);
  res.status(200).json({
    success: true,
    anonymized: false,
    message: "Account deleted successfully.",
  });
});
