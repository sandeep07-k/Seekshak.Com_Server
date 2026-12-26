const express = require("express");
const router = express.Router();
const { requireAuth, requireRole } = require("../middleware/authMiddleware");
const {
  getPaymentConfig,
  handleRazorpayWebhook,
  getMyPayments,
} = require("../controllers/paymentController");

router.get("/config", getPaymentConfig);
router.post("/webhook/razorpay", handleRazorpayWebhook);
router.get("/my-payments", requireAuth, requireRole("tutor"), getMyPayments);

module.exports = router;
