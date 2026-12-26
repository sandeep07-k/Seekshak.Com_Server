const express = require("express");
const router = express.Router();
const { sendEmailOtp, verifyEmailOtp } = require("../controllers/emailOtpController");
const { optionalAuth } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { sendEmailOtpSchema, verifyEmailOtpSchema } = require("../utils/schemas");

router.post("/send-email-otp", validate(sendEmailOtpSchema), sendEmailOtp);
router.post("/verify-email-otp", optionalAuth, validate(verifyEmailOtpSchema), verifyEmailOtp);

module.exports = router;
