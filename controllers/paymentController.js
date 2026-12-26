const crypto = require("crypto");
const Application = require("../models/Application");
const Payment = require("../models/Payment");
const User = require("../models/User");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { parsePagination, buildPaginationMeta } = require("../utils/helpers");
const { notifyUser } = require("../utils/notify");

const getPaymentProvider = () => {
  const configured = String(process.env.PAYMENT_PROVIDER || "").trim().toLowerCase();
  if (configured === "mock") return "mock";
  if (configured === "razorpay") return "razorpay";
  return process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET ? "razorpay" : "mock";
};

const getUnlockPriceInPaise = () => {
  const rupees = Number(process.env.UNLOCK_PRICE_INR);
  if (Number.isFinite(rupees) && rupees >= 0) {
    return Math.round(rupees * 100);
  }
  return 9900; // Default ₹99 per accepted match unlock
};

const isFirstUnlockFreeEnabled = () =>
  String(process.env.FIRST_UNLOCK_FREE || "false").trim().toLowerCase() === "true";

const safeCompareHex = (a, b) => {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const createRazorpayOrder = async ({ amountInPaise, currency = "INR", receipt, notes }) => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new AppError("Razorpay credentials are not configured on this server", 503);
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountInPaise,
      currency,
      receipt,
      notes,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new AppError(`Failed to create Razorpay order: ${errText}`, 502);
  }

  return response.json();
};

const markApplicationUnlocked = async (applicationId, payment, { replacementUsed = false } = {}) => {
  const now = new Date();
  const app = await Application.findOneAndUpdate(
    { _id: applicationId },
    {
      $set: {
        contactUnlocked: true,
        unlockedAt: now,
        unlockAmountInPaise: payment.amountInPaise,
        unlockPayment: payment._id,
        ...(replacementUsed ? { replacementUnlockUsed: true } : {}),
      },
    },
    { new: true }
  ).populate("student", "userId name phone email profileImage city area sublocality");

  if (app) {
    notifyUser({
      userId: app.studentUserId,
      user: app.student,
      type: "contact_unlocked",
      title: "Tutor unlocked your contact",
      message: `Your matched tutor unlocked your contact details for tuition #${app.tuitionCode}. You can now coordinate and confirm your demo!`,
      link: `/matches/${app._id}`,
      metadata: { applicationId: app._id, tuitionCode: app.tuitionCode },
      ctaLabel: "Schedule Demo",
    });
    notifyUser({
      userId: app.tutorUserId,
      type: "contact_unlocked",
      title: "Match contact unlocked!",
      message: `Student contact details for tuition #${app.tuitionCode} are now unlocked. Reach out and propose your demo timing.`,
      link: `/matches/${app._id}`,
      metadata: { applicationId: app._id, tuitionCode: app.tuitionCode },
      ctaLabel: "View Contact",
    });
  }

  return app;
};

const getDisputeWindowHours = () => {
  const hrs = Number(process.env.DISPUTE_WINDOW_HOURS);
  return Number.isFinite(hrs) && hrs > 0 ? hrs : 48;
};

// GET /api/payments/config  (Public — exposes safe checkout config for Seekshak.com)
exports.getPaymentConfig = (req, res) => {
  const provider = getPaymentProvider();
  const unlockPriceInPaise = getUnlockPriceInPaise();
  const disputeWindowHours = getDisputeWindowHours();

  res.status(200).json({
    success: true,
    provider,
    currency: "INR",
    unlockPriceInPaise,
    unlockPriceInr: Number((unlockPriceInPaise / 100).toFixed(2)),
    firstUnlockFree: isFirstUnlockFreeEnabled(),
    disputeWindowHours,
    policySummary: `Fee unlocks this student's verified phone & email to schedule your demo. It covers the matching service, not demo selection. Fake/unreachable number? Report within ${disputeWindowHours}h for a free replacement unlock.`,
    razorpayKeyId: provider === "razorpay" ? process.env.RAZORPAY_KEY_ID || null : null,
  });
};

// POST /api/applications/:applicationId/unlock/order  (Protected — matched tutor only)
exports.createUnlockOrder = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId).populate(
    "student",
    "userId name phone email profileImage city area"
  );
  if (!application) throw new AppError("Application not found", 404);
  if (application.tutorUserId !== req.user.userId) {
    throw new AppError("Only the matched tutor can unlock contact details", 403);
  }
  if (application.status !== "accepted") {
    throw new AppError(
      "Contact can only be unlocked after the student accepts your application",
      400
    );
  }

  if (application.contactUnlocked) {
    return res.status(200).json({
      success: true,
      alreadyUnlocked: true,
      message: "Contact is already unlocked",
      studentContact: {
        phone: application.student?.phone || "",
        email: application.student?.email || "",
      },
    });
  }

  const tutor = await User.findOne({ userId: req.user.userId });
  if (!tutor) throw new AppError("Tutor account not found", 404);

  // Priority 1: Use an admin-approved replacement unlock (from a verified bad/unreachable lead)
  const tutorWithReplacement = await User.findOneAndUpdate(
    { userId: tutor.userId, freeUnlockReplacements: { $gte: 1 } },
    { $inc: { freeUnlockReplacements: -1 } },
    { new: true }
  );

  if (tutorWithReplacement) {
    const payment = await Payment.create({
      application: application._id,
      post: application.post,
      payer: tutor._id,
      payerUserId: tutor.userId,
      purpose: "contact_unlock",
      provider: "replacement",
      amountInPaise: 0,
      currency: "INR",
      status: "paid",
      paidAt: new Date(),
    });

    const unlocked = await markApplicationUnlocked(application._id, payment, {
      replacementUsed: true,
    });

    return res.status(200).json({
      success: true,
      replacementApplied: true,
      unlocked: true,
      remainingReplacements: tutorWithReplacement.freeUnlockReplacements,
      message: "Unlocked using your free replacement unlock!",
      paymentId: payment._id,
      studentContact: {
        phone: unlocked.student?.phone || "",
        email: unlocked.student?.email || "",
      },
    });
  }

  // Priority 2: Launch promo: allow tutor's first match unlock for free when FIRST_UNLOCK_FREE=true
  if (isFirstUnlockFreeEnabled()) {
    const previousUnlocks = await Payment.countDocuments({
      payerUserId: tutor.userId,
      purpose: "contact_unlock",
      status: "paid",
    });

    if (previousUnlocks === 0) {
      const payment = await Payment.create({
        application: application._id,
        post: application.post,
        payer: tutor._id,
        payerUserId: tutor.userId,
        purpose: "contact_unlock",
        provider: "free_promo",
        amountInPaise: 0,
        currency: "INR",
        status: "paid",
        paidAt: new Date(),
      });

      const unlocked = await markApplicationUnlocked(application._id, payment);

      return res.status(200).json({
        success: true,
        freePromoApplied: true,
        unlocked: true,
        message: "First match unlocked free!",
        paymentId: payment._id,
        studentContact: {
          phone: unlocked.student?.phone || "",
          email: unlocked.student?.email || "",
        },
      });
    }
  }

  const amountInPaise = getUnlockPriceInPaise();
  if (amountInPaise === 0) {
    const payment = await Payment.create({
      application: application._id,
      post: application.post,
      payer: tutor._id,
      payerUserId: tutor.userId,
      purpose: "contact_unlock",
      provider: "free_promo",
      amountInPaise: 0,
      currency: "INR",
      status: "paid",
      paidAt: new Date(),
    });
    const unlocked = await markApplicationUnlocked(application._id, payment);
    return res.status(200).json({
      success: true,
      unlocked: true,
      message: "Match unlocked successfully",
      paymentId: payment._id,
      studentContact: {
        phone: unlocked.student?.phone || "",
        email: unlocked.student?.email || "",
      },
    });
  }

  const provider = getPaymentProvider();
  const receipt = `unlock_${application.tuitionCode}_${Date.now()}`.slice(0, 40);

  let orderId;
  if (provider === "razorpay") {
    const rzOrder = await createRazorpayOrder({
      amountInPaise,
      currency: "INR",
      receipt,
      notes: {
        applicationId: application._id.toString(),
        tuitionCode: String(application.tuitionCode),
        tutorUserId: tutor.userId,
      },
    });
    orderId = rzOrder.id;
  } else {
    orderId = `order_mock_${crypto.randomBytes(8).toString("hex")}`;
  }

  const payment = await Payment.create({
    application: application._id,
    post: application.post,
    payer: tutor._id,
    payerUserId: tutor.userId,
    purpose: "contact_unlock",
    provider,
    amountInPaise,
    currency: "INR",
    status: "created",
    razorpayOrderId: orderId,
  });

  res.status(201).json({
    success: true,
    unlocked: false,
    provider,
    paymentId: payment._id,
    order: {
      id: orderId,
      amount: amountInPaise,
      amountInr: Number((amountInPaise / 100).toFixed(2)),
      currency: "INR",
      receipt,
    },
    razorpayKeyId: provider === "razorpay" ? process.env.RAZORPAY_KEY_ID : null,
  });
});

// POST /api/applications/:applicationId/unlock/verify  (Protected — matched tutor only)
exports.verifyUnlockPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  const application = await Application.findById(req.params.applicationId);
  if (!application) throw new AppError("Application not found", 404);
  if (application.tutorUserId !== req.user.userId) {
    throw new AppError("You do not have permission to verify this payment", 403);
  }

  const payment = await Payment.findOne({
    razorpayOrderId: razorpay_order_id,
    application: application._id,
    payerUserId: req.user.userId,
  });
  if (!payment) throw new AppError("Payment order not found", 404);

  if (payment.status === "paid" && application.contactUnlocked) {
    const populated = await Application.findById(application._id).populate(
      "student",
      "userId name phone email profileImage city area"
    );
    return res.status(200).json({
      success: true,
      alreadyUnlocked: true,
      message: "Contact is already unlocked",
      studentContact: {
        phone: populated.student?.phone || "",
        email: populated.student?.email || "",
      },
    });
  }

  if (payment.provider === "razorpay") {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      throw new AppError("Razorpay secret is not configured", 503);
    }
    const expected = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (!safeCompareHex(expected, razorpay_signature || "")) {
      payment.status = "failed";
      payment.failureReason = "Invalid payment signature";
      await payment.save();
      throw new AppError("Payment verification failed: invalid signature", 400);
    }
  } else if (payment.provider === "mock") {
    if (getPaymentProvider() !== "mock") {
      throw new AppError("Mock payments are disabled", 403);
    }
  }

  payment.status = "paid";
  payment.razorpayPaymentId = razorpay_payment_id;
  payment.razorpaySignature = razorpay_signature || "mock";
  payment.paidAt = new Date();
  await payment.save();

  const unlocked = await markApplicationUnlocked(application._id, payment);

  res.status(200).json({
    success: true,
    unlocked: true,
    message: "Payment verified! Student contact details unlocked.",
    paymentId: payment._id,
    studentContact: {
      phone: unlocked.student?.phone || "",
      email: unlocked.student?.email || "",
    },
  });
});

// POST /api/payments/webhook/razorpay  (Razorpay server-to-server webhook with HMAC check)
exports.handleRazorpayWebhook = asyncHandler(async (req, res) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new AppError("Webhook secret is not configured", 503);
  }

  const signature = req.header("x-razorpay-signature");
  const rawBody = req.rawBody;
  if (!signature || !rawBody) {
    throw new AppError("Missing webhook signature or payload", 400);
  }

  const expected = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  if (!safeCompareHex(expected, signature)) {
    throw new AppError("Invalid webhook signature", 400);
  }

  const eventId = req.header("x-razorpay-event-id") || undefined;
  const event = req.body?.event;
  const paymentEntity = req.body?.payload?.payment?.entity;
  const orderEntity = req.body?.payload?.order?.entity;
  const orderId = paymentEntity?.order_id || orderEntity?.id;

  if (!orderId) {
    return res.status(200).json({ received: true, ignored: true });
  }

  // Idempotency guard
  if (eventId) {
    const alreadyProcessed = await Payment.exists({ webhookEventId: eventId });
    if (alreadyProcessed) {
      return res.status(200).json({ received: true, duplicate: true });
    }
  }

  const payment = await Payment.findOne({ razorpayOrderId: orderId });
  if (!payment) {
    return res.status(200).json({ received: true, unknownOrder: true });
  }

  if (event === "payment.captured" || event === "order.paid") {
    if (payment.status !== "paid") {
      payment.status = "paid";
      payment.razorpayPaymentId = paymentEntity?.id || payment.razorpayPaymentId;
      payment.webhookEventId = eventId;
      payment.paidAt = new Date();
      await payment.save();
    }
    await markApplicationUnlocked(payment.application, payment);
  } else if (event === "payment.failed" && payment.status !== "paid") {
    payment.status = "failed";
    payment.failureReason = paymentEntity?.error_description || "Payment failed";
    payment.webhookEventId = eventId;
    await payment.save();
  }

  res.status(200).json({ received: true });
});

// GET /api/payments/my-payments  (Protected — authenticated tutor receipts)
exports.getMyPayments = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  const filter = { payerUserId: req.user.userId };
  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate("post", "tuitionCode title subject className city area")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    payments,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

exports.getUnlockPriceInPaise = getUnlockPriceInPaise;
exports.isFirstUnlockFreeEnabled = isFirstUnlockFreeEnabled;
