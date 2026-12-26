const mongoose = require("mongoose");

const studentProfileSchema = new mongoose.Schema(
  {
    gradeClass: { type: String, trim: true, default: "" },
    educationBoard: { type: String, trim: true, default: "" },
    schoolName: { type: String, trim: true, default: "" },
    preferredSubjects: [{ type: String, trim: true }],
    preferredMode: {
      type: String,
      enum: ["online", "offline", "both", ""],
      default: "",
    },
    learningGoals: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { _id: false }
);

const tutorProfileSchema = new mongoose.Schema(
  {
    headline: { type: String, trim: true, maxlength: 120, default: "" },
    bio: { type: String, trim: true, maxlength: 1500, default: "" },
    subjects: [{ type: String, trim: true }],
    classesTaught: [{ type: String, trim: true }],
    educationBoards: [{ type: String, trim: true }],
    qualifications: [{ type: String, trim: true }],
    experienceYears: { type: Number, min: 0, max: 60, default: 0 },
    hourlyFee: { type: Number, min: 0, default: 0 },
    monthlyFee: { type: Number, min: 0, default: 0 },
    teachingMode: {
      type: String,
      enum: ["online", "offline", "both", ""],
      default: "both",
    },
    gender: {
      type: String,
      enum: ["male", "female", "other", ""],
      default: "",
    },
    languages: [{ type: String, trim: true }],
    availability: { type: String, trim: true, default: "" },
    isAvailable: { type: Boolean, default: true },
    ratingAvg: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    userId: { type: String, unique: true, required: true, index: true },
    name: { type: String, trim: true, default: "" },
    role: {
      type: String,
      enum: ["student", "tutor"],
      required: true,
      index: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
    },
    emailVerified: { type: Boolean, default: false },
    phone: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    phoneVerified: { type: Boolean, default: false },
    passwordHash: { type: String, select: false },
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
    },
    profileImage: { type: String, default: "" },
    profileImagePublicId: { type: String, default: "" },

    // Location (GeoJSON Point: [longitude, latitude])
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        default: [0, 0],
      },
    },
    sublocality: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "", index: true },
    state: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "" },
    approxArea: { type: String, trim: true, default: "" },

    studentProfile: { type: studentProfileSchema, default: () => ({}) },
    tutorProfile: { type: tutorProfileSchema, default: () => ({}) },

    // Strictly for admin-approved replacement unlocks on bad/unreachable leads (NOT a paid wallet)
    freeUnlockReplacements: { type: Number, min: 0, default: 0 },

    isVerified: { type: Boolean, default: false, index: true },
    kycStatus: {
      type: String,
      enum: ["none", "pending", "approved", "rejected"],
      default: "none",
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

userSchema.index({ location: "2dsphere" });
userSchema.index({
  name: "text",
  "tutorProfile.headline": "text",
  "tutorProfile.bio": "text",
  "tutorProfile.subjects": "text",
  city: "text",
  area: "text",
});

module.exports = mongoose.model("User", userSchema);
