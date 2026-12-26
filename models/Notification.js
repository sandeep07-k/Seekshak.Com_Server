const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    recipientUserId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: [
        "application_received",
        "application_shortlisted",
        "application_accepted",
        "application_rejected",
        "contact_unlocked",
        "demo_proposed",
        "demo_confirmed",
        "demo_completed",
        "demo_cancelled",
        "dispute_opened",
        "dispute_resolved",
        "kyc_approved",
        "kyc_rejected",
        "review_received",
        "system",
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    link: { type: String, trim: true, default: "" },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
