const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Otp = require("../models/Otp");
const { sendEmail, buildEmailTemplate, isEmailConfigured } = require("../utils/mailer");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const {
  normalizePhone,
  generateUserId,
  sanitizeUser,
  signToken,
  setAuthCookie,
  clearAuthCookie,
} = require("../utils/helpers");

const VALID_ROLES = ["student", "tutor"];

const normalizeRole = (role) => {
  const value = String(role || "").trim().toLowerCase();
  if (!VALID_ROLES.includes(value)) return null;
  return value;
};

// POST /api/auth/signup  (Firebase phone OTP verified)
exports.signup = asyncHandler(async (req, res) => {
  const role = normalizeRole(req.body.role);
  if (!role) {
    throw new AppError("Role must be 'student' or 'tutor'", 400);
  }

  const phone = req.phone; // Always trust verified Firebase token phone
  const firebaseUid = req.firebaseUid;
  if (!phone) {
    throw new AppError("A verified phone number is required for Firebase signup", 400);
  }

  const existingByPhone = await User.findOne({ $or: [{ phone }, { firebaseUid }] });
  if (existingByPhone) {
    throw new AppError("Account already exists. Please log in.", 409);
  }

  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : undefined;
  if (email) {
    const existingByEmail = await User.findOne({ email });
    if (existingByEmail) {
      throw new AppError("Email is already registered", 409);
    }
  }

  const userId = await generateUserId(User, role);
  const newUser = await User.create({
    userId,
    name: req.body.name ? String(req.body.name).trim() : "",
    role,
    phone,
    phoneVerified: true,
    email,
    firebaseUid,
  });

  const token = signToken(newUser);
  setAuthCookie(res, token);

  res.status(201).json({
    success: true,
    message: "Signup successful",
    userId: newUser.userId,
    role: newUser.role,
    token,
    user: sanitizeUser(newUser),
  });
});

// POST /api/auth/login  (Firebase phone OTP verified)
exports.login = asyncHandler(async (req, res) => {
  const phone = req.phone;
  const requestedRole = req.body.role ? normalizeRole(req.body.role) : null;

  if (!phone) {
    throw new AppError("Verified phone number is required", 400);
  }

  const query = { phone };
  if (requestedRole) query.role = requestedRole;

  const user = await User.findOne(query);
  if (!user) {
    throw new AppError("User not found. Please sign up first.", 404);
  }

  if (!user.isActive) {
    throw new AppError("Account is deactivated. Please contact support.", 403);
  }

  if (!user.firebaseUid && req.firebaseUid) {
    user.firebaseUid = req.firebaseUid;
    user.phoneVerified = true;
    await user.save();
  }

  const token = signToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    message: "Login successful",
    userId: user.userId,
    role: user.role,
    token,
    user: sanitizeUser(user),
  });
});

// POST /api/auth/register  (Website Email + Password signup)
exports.registerWithEmail = asyncHandler(async (req, res) => {
  const { name, email, password, phone } = req.body;
  const role = normalizeRole(req.body.role);

  if (!role) {
    throw new AppError("Role must be 'student' or 'tutor'", 400);
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedPhone = phone ? normalizePhone(phone) : undefined;

  const existingEmail = await User.findOne({ email: normalizedEmail });
  if (existingEmail) {
    throw new AppError("Email is already registered", 409);
  }

  if (normalizedPhone) {
    const existingPhone = await User.findOne({ phone: normalizedPhone });
    if (existingPhone) {
      throw new AppError("Phone number is already registered", 409);
    }
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const userId = await generateUserId(User, role);

  const newUser = await User.create({
    userId,
    name: String(name).trim(),
    role,
    email: normalizedEmail,
    phone: normalizedPhone,
    passwordHash,
  });

  const token = signToken(newUser);
  setAuthCookie(res, token);

  res.status(201).json({
    success: true,
    message: "Account created successfully",
    userId: newUser.userId,
    role: newUser.role,
    token,
    user: sanitizeUser(newUser),
  });
});

// POST /api/auth/login-email  (Website Email + Password login)
exports.loginWithEmail = asyncHandler(async (req, res) => {
  const normalizedEmail = String(req.body.email).trim().toLowerCase();
  const { password } = req.body;

  const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
  if (!user || !user.passwordHash) {
    throw new AppError("Invalid email or password", 401);
  }

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) {
    throw new AppError("Invalid email or password", 401);
  }

  if (!user.isActive) {
    throw new AppError("Account is deactivated. Please contact support.", 403);
  }

  const token = signToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    message: "Login successful",
    userId: user.userId,
    role: user.role,
    token,
    user: sanitizeUser(user),
  });
});

// POST /api/auth/logout
exports.logout = (req, res) => {
  clearAuthCookie(res);
  res.status(200).json({ success: true, message: "Logged out successfully" });
};

// GET /api/auth/me  (Protected)
exports.getMe = asyncHandler(async (req, res) => {
  const user = await User.findOne({ userId: req.user.userId });
  if (!user) {
    throw new AppError("User not found", 404);
  }
  res.status(200).json({ success: true, user: sanitizeUser(user) });
});

// GET /api/auth/get-role  (Protected via verifyFirebaseToken — fixes unauthenticated JWT minting)
exports.getRoleByPhone = asyncHandler(async (req, res) => {
  const phone = req.phone;
  if (!phone) {
    throw new AppError("Verified phone number is required", 400);
  }

  const user = await User.findOne({ phone });
  if (!user) {
    throw new AppError("User not found", 404);
  }

  const token = signToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    role: user.role,
    userId: user.userId,
    token,
    message: "Role fetched successfully",
  });
});

// GET /api/auth/check-user?phone=...&email=...
exports.checkUserExists = asyncHandler(async (req, res) => {
  const { phone, email } = req.query;

  if (!phone && !email) {
    throw new AppError("Phone number or email is required", 400);
  }

  const conditions = [];
  if (phone) {
    conditions.push({ phone: normalizePhone(String(phone)) });
  }
  if (email) {
    conditions.push({ email: String(email).trim().toLowerCase() });
  }

  const exists = await User.exists({ $or: conditions });

  res.status(200).json({
    success: true,
    exists: Boolean(exists),
    message: exists
      ? "An account with these details already exists. Please log in."
      : "Available for registration",
  });
});

// POST /api/auth/forgot-password  (Sends 6-digit reset OTP; generic response prevents enumeration)
exports.forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email).trim().toLowerCase();
  const genericMsg = "If an account exists with this email, a password reset code has been sent.";

  const user = await User.findOne({ email });
  if (!user) {
    return res.status(200).json({ success: true, message: genericMsg });
  }

  const otp = crypto.randomInt(100000, 999999).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await Otp.deleteMany({ email, purpose: "reset_password" });
  await Otp.create({ email, otpHash, purpose: "reset_password", expiresAt, attempts: 0 });

  if (isEmailConfigured()) {
    await sendEmail({
      to: email,
      subject: "Reset your Seekshak.com password",
      html: buildEmailTemplate({
        title: "Reset your password",
        message: `Use this 6-digit code to reset your Seekshak.com password:<br/><br/><strong style="font-size: 26px; letter-spacing: 6px; color: #2563eb;">${otp}</strong><br/><br/>This code expires in 10 minutes. If you did not request a reset, you can safely ignore this email.`,
      }),
    });
  }

  res.status(200).json({
    success: true,
    message: genericMsg,
    ...(process.env.NODE_ENV !== "production" && !isEmailConfigured() ? { devOtp: otp } : {}),
  });
});

// POST /api/auth/reset-password
exports.resetPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email).trim().toLowerCase();
  const { otp, newPassword } = req.body;

  const record = await Otp.findOne({ email, purpose: "reset_password" });
  if (!record) throw new AppError("Invalid or expired reset code", 400);

  if (record.expiresAt < new Date()) {
    await Otp.deleteOne({ _id: record._id });
    throw new AppError("Reset code expired. Please request a new one.", 400);
  }

  if (record.attempts >= 5) {
    await Otp.deleteOne({ _id: record._id });
    throw new AppError("Too many failed attempts. Please request a new reset code.", 429);
  }

  const valid = await bcrypt.compare(otp, record.otpHash);
  if (!valid) {
    record.attempts += 1;
    await record.save();
    throw new AppError("Invalid reset code", 400);
  }

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) throw new AppError("Account not found", 404);

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.emailVerified = true;
  await user.save();
  await Otp.deleteOne({ _id: record._id });

  clearAuthCookie(res);

  res.status(200).json({
    success: true,
    message: "Password reset successfully. Please log in with your new password.",
  });
});

// POST /api/auth/change-password  (Protected)
exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findOne({ userId: req.user.userId }).select("+passwordHash");
  if (!user) throw new AppError("User not found", 404);

  if (user.passwordHash) {
    if (!currentPassword) {
      throw new AppError("Current password is required", 400);
    }
    const matches = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!matches) {
      throw new AppError("Current password is incorrect", 401);
    }
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();

  res.status(200).json({
    success: true,
    message: "Password updated successfully",
  });
});
