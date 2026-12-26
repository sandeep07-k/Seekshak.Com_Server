const mongoose = require("mongoose");

const demoSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["none", "proposed", "confirmed", "completed", "cancelled"],
      default: "none",
    },
    proposedBy: {
      type: String,
      enum: ["student", "tutor", ""],
      default: "",
    },
    scheduledAt: { type: Date },
    mode: {
      type: String,
      enum: ["online", "offline", "home", ""],
      default: "",
    },
    meetingLinkOrLocation: { type: String, trim: true, maxlength: 500, default: "" },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    studentConfirmed: { type: Boolean, default: false },
    tutorConfirmed: { type: Boolean, default: false },
    confirmedAt: { type: Date },
    completedAt: { type: Date },
    cancelledBy: { type: String, enum: ["student", "tutor", ""], default: "" },
    cancelReason: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { _id: false }
);

const disputeSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["none", "open", "resolved_replacement", "rejected"],
      default: "none",
    },
    reason: {
      type: String,
      enum: [
        "wrong_number",
        "student_unresponsive",
        "student_cancelled_before_contact",
        "duplicate_post",
        "other",
        "",
      ],
      default: "",
    },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    reportedAt: { type: Date },
    resolvedAt: { type: Date },
    adminNote: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { _id: false }
);

const applicationSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true, index: true },
    tuitionCode: { type: Number, required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentUserId: { type: String, required: true, index: true },
    tutor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tutorUserId: { type: String, required: true, index: true },

    message: { type: String, trim: true, maxlength: 1000, default: "" },
    proposedFee: { type: Number, min: 0 },
    demoRequestedDate: { type: String, trim: true, default: "" },
    status: {
      type: String,
      enum: ["pending", "shortlisted", "accepted", "rejected", "withdrawn"],
      default: "pending",
      index: true,
    },
    studentNote: { type: String, trim: true, maxlength: 500, default: "" },
    acceptedAt: { type: Date },

    // Direct Pay-Per-Unlock state (contacts remain hidden until contactUnlocked === true)
    contactUnlocked: { type: Boolean, default: false, index: true },
    unlockedAt: { type: Date },
    unlockAmountInPaise: { type: Number, min: 0, default: 0 },
    unlockPayment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment" },
    replacementUnlockUsed: { type: Boolean, default: false },

    // Demo scheduling & mutual confirmation (convenience tool after contact unlock)
    demo: { type: demoSchema, default: () => ({}) },

    // Bad-lead / unreachable-student dispute (eligible for 1 free replacement unlock if verified)
    dispute: { type: disputeSchema, default: () => ({}) },
  },
  { timestamps: true }
);

applicationSchema.index({ post: 1, tutorUserId: 1 }, { unique: true });

module.exports = mongoose.model("Application", applicationSchema);
