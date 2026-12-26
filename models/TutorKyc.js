const mongoose = require("mongoose");

const kycDocumentSchema = new mongoose.Schema(
  {
    docType: {
      type: String,
      enum: ["id_front", "id_back", "qualification_proof"],
      required: true,
    },
    storageProvider: {
      type: String,
      enum: ["local", "cloudinary"],
      default: "local",
    },
    filename: { type: String, default: "" },
    publicId: { type: String, default: "" },
    resourceType: { type: String, default: "image" },
    format: { type: String, default: "" },
    originalName: { type: String, trim: true, default: "" },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const tutorKycSchema = new mongoose.Schema(
  {
    tutor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    tutorUserId: { type: String, required: true, unique: true, index: true },

    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    idType: {
      type: String,
      enum: ["aadhaar", "pan", "driving_license", "passport", "voter_id"],
      required: true,
    },
    // Privacy: store ONLY the last 4 characters/digits (never full government ID numbers)
    idLast4: {
      type: String,
      trim: true,
      maxlength: 4,
      default: "",
    },
    qualificationNote: { type: String, trim: true, maxlength: 300, default: "" },
    documents: { type: [kycDocumentSchema], default: [] },

    submittedAt: { type: Date, default: Date.now },
    reviewedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 300, default: "" },
    adminNote: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("TutorKyc", tutorKycSchema);
