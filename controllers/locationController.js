const Location = require("../models/Location");
const User = require("../models/User");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const {
  isValidCoordinatePair,
  sanitizePublicTutor,
  parsePagination,
  buildPaginationMeta,
  escapeRegex,
} = require("../utils/helpers");

// POST /api/location/update  (Protected)
const updateLocation = asyncHandler(async (req, res) => {
  const { latitude, longitude, area = "", city = "", state = "", country = "", sublocality = "" } =
    req.body;

  if (!isValidCoordinatePair(latitude, longitude)) {
    throw new AppError("Valid latitude and longitude are required", 400);
  }

  const user = await User.findOne({ userId: req.user.userId });
  if (!user) throw new AppError("User not found", 404);

  const coords = [Number(longitude), Number(latitude)];
  const approxArea = [sublocality, area, city].filter(Boolean).join(", ");

  await Location.findOneAndUpdate(
    { userId: user.userId },
    {
      $set: {
        user: user._id,
        userId: user.userId,
        location: { type: "Point", coordinates: coords },
        sublocality: sublocality.trim(),
        area: area.trim(),
        city: city.trim(),
        state: state.trim(),
        country: country.trim(),
      },
    },
    { upsert: true, new: true }
  );

  // Keep User document location in sync for fast directory queries
  user.location = { type: "Point", coordinates: coords };
  user.sublocality = sublocality.trim();
  user.area = area.trim();
  user.city = city.trim();
  user.state = state.trim();
  user.country = country.trim();
  if (approxArea) user.approxArea = approxArea;
  await user.save();

  res.status(200).json({
    success: true,
    message: "Location updated successfully",
    location: { latitude: Number(latitude), longitude: Number(longitude), sublocality, area, city, state, country },
  });
});

// GET /api/location/nearby  (Protected — finds nearby tutors)
const getNearbyTutors = asyncHandler(async (req, res) => {
  const { lat, lon, radiusKm = 10, subject, mode } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  let longitude;
  let latitude;

  if (lat !== undefined && lon !== undefined) {
    if (!isValidCoordinatePair(lat, lon)) {
      throw new AppError("Invalid latitude or longitude", 400);
    }
    latitude = Number(lat);
    longitude = Number(lon);
  } else {
    const userLocation = await Location.findOne({ userId: req.user.userId });
    if (!userLocation) {
      throw new AppError("User location not found. Update your location or pass lat and lon.", 400);
    }
    [longitude, latitude] = userLocation.location.coordinates;
  }

  const maxDistance = Math.min(200, Math.max(1, Number(radiusKm) || 10)) * 1000;

  const query = {
    role: "tutor",
    isActive: true,
    userId: { $ne: req.user.userId },
    "tutorProfile.isAvailable": { $ne: false },
  };

  if (subject) {
    query["tutorProfile.subjects"] = new RegExp(escapeRegex(String(subject).trim()), "i");
  }
  if (mode && ["online", "offline", "both"].includes(String(mode).toLowerCase())) {
    const m = String(mode).toLowerCase();
    query["tutorProfile.teachingMode"] =
      m === "both" ? { $in: ["online", "offline", "both"] } : { $in: [m, "both"] };
  }

  const [result] = await User.aggregate([
    {
      $geoNear: {
        near: { type: "Point", coordinates: [longitude, latitude] },
        distanceField: "distanceMeters",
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

  res.status(200).json({
    success: true,
    tutors,
    educators: tutors, // alias for legacy consumers
    pagination: buildPaginationMeta(total, page, limit),
  });
});

module.exports = {
  updateLocation,
  getNearbyTutors,
};
