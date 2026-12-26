const mongoose = require("mongoose");
const AutoIncrement = require("mongoose-sequence")(mongoose);

const postSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tuitionCode: { type: Number, unique: true },

    title: { type: String, trim: true, maxlength: 140, default: "" },
    className: { type: String, trim: true, default: "" },
    subject: { type: String, trim: true, default: "" },
    subjects: [{ type: String, trim: true }],
    educationBoard: { type: String, trim: true, default: "" },
    fee: { type: String, trim: true, default: "" },
    feeAmount: { type: Number, min: 0, default: 0 },
    feeType: {
      type: String,
      enum: ["monthly", "hourly", "negotiable"],
      default: "monthly",
    },
    classSchedule: { type: String, trim: true, default: "" },
    classTiming: { type: String, trim: true, default: "" },
    gender: { type: String, trim: true, default: "any" },
    demoClassDate: { type: String, trim: true, default: "" },
    modeOfClass: {
      type: String,
      enum: ["online", "offline", "home", "both"],
      default: "offline",
      index: true,
    },
    qualification: { type: String, trim: true, default: "" },
    specialReq: { type: String, trim: true, maxlength: 1000, default: "" },

    // Location details
    latitude: { type: Number },
    longitude: { type: Number },
    sublocality: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "", index: true },
    state: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "" },

    // GeoJSON location for spatial queries: [longitude, latitude]
    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
        default: "Point",
      },
      coordinates: {
        type: [Number],
        required: true,
        default: [0, 0],
      },
    },

    postedDate: { type: String, required: true },
    expiresAt: {
      type: Date,
      default: () => {
        const days = parseInt(process.env.POST_EXPIRY_DAYS, 10) || 60;
        return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      },
      index: true,
    },
    applicationsCount: { type: Number, min: 0, default: 0 },
    status: {
      type: String,
      enum: ["active", "expired", "paused", "filled"],
      default: "active",
      index: true,
    },
  },
  { timestamps: true }
);

postSchema.index({ location: "2dsphere" });
postSchema.index({ status: 1, city: 1, modeOfClass: 1, createdAt: -1 });
postSchema.index({
  title: "text",
  subject: "text",
  subjects: "text",
  className: "text",
  educationBoard: "text",
  city: "text",
  area: "text",
});

postSchema.plugin(AutoIncrement, { inc_field: "tuitionCode", start_seq: 10001 });

module.exports = mongoose.model("Post", postSchema);
