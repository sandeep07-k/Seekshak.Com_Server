const mongoose = require("mongoose");

const locationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    userId: { type: String, required: true, unique: true, index: true },

    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
        default: "Point",
      },
      coordinates: {
        type: [Number],
        required: true, // [longitude, latitude]
      },
    },

    sublocality: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

locationSchema.index({ location: "2dsphere" });

module.exports = mongoose.model("Location", locationSchema);
