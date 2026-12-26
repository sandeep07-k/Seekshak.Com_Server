const express = require("express");
const router = express.Router();
const {
  signup,
  login,
  registerWithEmail,
  loginWithEmail,
  logout,
  getMe,
  checkUserExists,
  getRoleByPhone,
  forgotPassword,
  resetPassword,
  changePassword,
} = require("../controllers/authcontroller");
const verifyFirebaseToken = require("../middleware/verifyFirebaseToken");
const { requireAuth } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  firebaseSignupSchema,
  firebaseLoginSchema,
  emailRegisterSchema,
  emailLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} = require("../utils/schemas");

// Firebase phone OTP auth
router.post("/signup", validate(firebaseSignupSchema), verifyFirebaseToken, signup);
router.post("/login", validate(firebaseLoginSchema), verifyFirebaseToken, login);
router.get("/get-role", verifyFirebaseToken, getRoleByPhone);

// Website email + password auth
router.post("/register", validate(emailRegisterSchema), registerWithEmail);
router.post("/login-email", validate(emailLoginSchema), loginWithEmail);

// Password management
router.post("/forgot-password", validate(forgotPasswordSchema), forgotPassword);
router.post("/reset-password", validate(resetPasswordSchema), resetPassword);
router.post("/change-password", requireAuth, validate(changePasswordSchema), changePassword);

// Session & account helpers
router.post("/logout", logout);
router.get("/me", requireAuth, getMe);
router.get("/check-user", checkUserExists);

module.exports = router;
