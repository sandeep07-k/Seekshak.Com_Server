const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    application: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Application",
      required: true,
      index: true,
    },
    post: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
    payer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    payerUserId: { type: String, required: true, index: true },

    purpose: {
      type: String,
      enum: ["contact_unlock"],
      default: "contact_unlock",
    },
    provider: {
      type: String,
      enum: ["razorpay", "mock", "free_promo", "replacement"],
      required: true,
    },
    amountInPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },
    status: {
      type: String,
      enum: ["created", "paid", "failed", "refunded"],
      default: "created",
      index: true,
    },

    razorpayOrderId: { type: String, unique: true, sparse: true },
    razorpayPaymentId: { type: String, unique: true, sparse: true },
    razorpaySignature: { type: String },
    webhookEventId: { type: String, unique: true, sparse: true },
    failureReason: { type: String, default: "" },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Payment", paymentSchema);
