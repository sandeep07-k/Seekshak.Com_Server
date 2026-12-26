const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const Otp = require("../models/Otp");
const User = require("../models/User");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { isEmailConfigured, sendEmail, buildEmailTemplate } = require("../utils/mailer");

const MAX_OTP_ATTEMPTS = 5;
const OTP_TTL_MINUTES = 10;

const generateOtp = () => crypto.randomInt(100000, 999999).toString();

// POST /api/email/send-email-otp
exports.sendEmailOtp = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const purpose = req.body.purpose || "verify_email";

  if (!isEmailConfigured()) {
    throw new AppError("Email service is not configured on this server", 503);
  }

  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  await Otp.deleteMany({ email, purpose });
  await Otp.create({ email, otpHash, purpose, expiresAt, attempts: 0 });

  await sendEmail({
    to: email,
    subject: "Seekshak.com — Email Verification Code",
    html: buildEmailTemplate({
      title: "Verify your email",
      message: `Your one-time verification code is:<br/><br/><strong style="font-size: 28px; letter-spacing: 6px; color: #2563eb;">${otp}</strong><br/><br/>This code expires in ${OTP_TTL_MINUTES} minutes. If you did not request this, you can safely ignore this email.`,
    }),
  });

  res.status(200).json({
    success: true,
    message: "OTP sent successfully",
  });
});

// POST /api/email/verify-email-otp
exports.verifyEmailOtp = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const otp = String(req.body.otp || "").trim();
  const purpose = req.body.purpose || "verify_email";

  const record = await Otp.findOne({ email, purpose });
  if (!record) {
    throw new AppError("Invalid or expired OTP", 400);
  }

  if (record.expiresAt < new Date()) {
    await Otp.deleteOne({ _id: record._id });
    throw new AppError("OTP expired. Please request a new one.", 400);
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await Otp.deleteOne({ _id: record._id });
    throw new AppError("Too many failed attempts. Please request a new OTP.", 429);
  }

  const isValid = await bcrypt.compare(otp, record.otpHash);
  if (!isValid) {
    record.attempts += 1;
    await record.save();
    throw new AppError("Invalid OTP", 400);
  }

  await Otp.deleteOne({ _id: record._id });

  if (req.user) {
    await User.findOneAndUpdate(
      { userId: req.user.userId, email },
      { $set: { emailVerified: true } }
    );
  }

  res.status(200).json({
    success: true,
    message: "Email verified successfully",
  });
});
