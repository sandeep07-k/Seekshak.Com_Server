const mongoose = require("mongoose");
const Post = require("../models/Post");
const User = require("../models/User");
const Application = require("../models/Application");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { parsePagination, buildPaginationMeta, sanitizePublicTutor } = require("../utils/helpers");
const { notifyUser } = require("../utils/notify");

const getUnlockPriceInPaise = () => {
  const rupees = Number(process.env.UNLOCK_PRICE_INR);
  return Number.isFinite(rupees) && rupees >= 0 ? Math.round(rupees * 100) : 9900;
};

const findPost = async (identifier) => {
  const trimmed = String(identifier || "").trim();
  if (mongoose.Types.ObjectId.isValid(trimmed)) return Post.findById(trimmed);
  if (/^\d+$/.test(trimmed)) return Post.findOne({ tuitionCode: Number(trimmed) });
  return null;
};

const ensureMatchParticipant = (application, userId) => {
  if (!application) throw new AppError("Application not found", 404);
  const isStudent = application.studentUserId === userId;
  const isTutor = application.tutorUserId === userId;
  if (!isStudent && !isTutor) {
    throw new AppError("You do not have access to this application", 403);
  }
  return { isStudent, isTutor, role: isStudent ? "student" : "tutor" };
};

const formatApplicationForViewer = (app, viewerRole) => {
  const unlockPriceInPaise = getUnlockPriceInPaise();
  const base = {
    _id: app._id,
    post: app.post,
    tuitionCode: app.tuitionCode,
    message: app.message,
    proposedFee: app.proposedFee,
    demoRequestedDate: app.demoRequestedDate,
    status: app.status,
    studentNote: app.studentNote,
    acceptedAt: app.acceptedAt || null,
    contactUnlocked: Boolean(app.contactUnlocked),
    unlockedAt: app.unlockedAt || null,
    unlockAmountInPaise: app.unlockAmountInPaise || 0,
    replacementUnlockUsed: Boolean(app.replacementUnlockUsed),
    unlockPriceInPaise,
    unlockPriceInr: Number((unlockPriceInPaise / 100).toFixed(2)),
    demo: app.demo || { status: "none" },
    dispute: app.dispute || { status: "none" },
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
  };

  if (app.tutor) {
    base.tutor = sanitizePublicTutor(app.tutor);
    if (viewerRole === "student" && app.contactUnlocked) {
      base.tutorContact = {
        phone: app.tutor.phone || "",
        email: app.tutor.email || "",
      };
    }
  }

  if (app.student) {
    base.student = {
      _id: app.student._id,
      userId: app.student.userId,
      name: app.student.name || "Student",
      profileImage: app.student.profileImage || "",
      city: app.student.city || "",
      area: app.student.area || "",
    };
    if (viewerRole === "tutor" && app.contactUnlocked) {
      base.studentContact = {
        phone: app.student.phone || "",
        email: app.student.email || "",
      };
    }
  }

  return base;
};

// POST /api/applications/posts/:postId/apply  (Protected — tutor only, FREE)
exports.applyToPost = asyncHandler(async (req, res) => {
  const post = await findPost(req.params.postId);
  if (!post) throw new AppError("Tuition post not found", 404);
  if (post.status !== "active") {
    throw new AppError("This tuition post is no longer accepting applications", 400);
  }
  if (post.userId === req.user.userId) {
    throw new AppError("You cannot apply to your own post", 400);
  }

  const tutor = await User.findOne({ userId: req.user.userId });
  if (!tutor) throw new AppError("Tutor account not found", 404);

  const existing = await Application.findOne({ post: post._id, tutorUserId: tutor.userId });
  if (existing && existing.status !== "withdrawn") {
    throw new AppError("You have already applied to this tuition post", 409);
  }

  let application;
  if (existing && existing.status === "withdrawn") {
    existing.status = "pending";
    existing.message = req.body.message || "";
    existing.proposedFee = req.body.proposedFee;
    existing.demoRequestedDate = req.body.demoRequestedDate || "";
    existing.contactUnlocked = false;
    existing.acceptedAt = undefined;
    existing.unlockedAt = undefined;
    existing.demo = { status: "none" };
    await existing.save();
    application = existing;
  } else {
    application = await Application.create({
      post: post._id,
      tuitionCode: post.tuitionCode,
      student: post.author,
      studentUserId: post.userId,
      tutor: tutor._id,
      tutorUserId: tutor.userId,
      message: req.body.message || "",
      proposedFee: req.body.proposedFee,
      demoRequestedDate: req.body.demoRequestedDate || "",
    });
  }

  const count = await Application.countDocuments({
    post: post._id,
    status: { $ne: "withdrawn" },
  });
  await Post.findByIdAndUpdate(post._id, { $set: { applicationsCount: count } });

  notifyUser({
    userId: post.userId,
    type: "application_received",
    title: "New tutor application",
    message: `${tutor.name || "A tutor"} applied for your tuition post #${post.tuitionCode} (${post.title || post.subject}).`,
    link: `/posts/${post.tuitionCode}/applications`,
    metadata: { postId: post._id, applicationId: application._id, tuitionCode: post.tuitionCode },
    ctaLabel: "View Applicants",
  });

  res.status(201).json({
    success: true,
    message: "Application submitted successfully",
    application,
  });
});

// GET /api/applications/my-applications  (Protected — tutor only)
exports.getMyApplications = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 12, 50);

  const filter = { tutorUserId: req.user.userId };
  if (status && ["pending", "shortlisted", "accepted", "rejected", "withdrawn"].includes(status)) {
    filter.status = status;
  }

  const [applications, total] = await Promise.all([
    Application.find(filter)
      .populate(
        "post",
        "tuitionCode title className subject city area fee feeType modeOfClass status postedDate"
      )
      .populate("student", "userId name profileImage city area phone email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Application.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    applications: applications.map((a) => formatApplicationForViewer(a, "tutor")),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/applications/:applicationId  (Protected — matched student OR tutor)
exports.getApplicationById = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId)
    .populate(
      "post",
      "tuitionCode title className subject subjects educationBoard city area fee feeType classSchedule classTiming modeOfClass status postedDate"
    )
    .populate("tutor")
    .populate("student", "userId name profileImage city area phone email");

  const { role } = ensureMatchParticipant(application, req.user.userId);

  res.status(200).json({
    success: true,
    application: formatApplicationForViewer(application, role),
  });
});

// DELETE /api/applications/:applicationId  (Protected — tutor withdraws own application)
exports.withdrawApplication = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId);
  if (!application) throw new AppError("Application not found", 404);
  if (application.tutorUserId !== req.user.userId) {
    throw new AppError("You do not have permission to withdraw this application", 403);
  }
  if (application.contactUnlocked) {
    throw new AppError("Cannot withdraw an application after contact has been unlocked", 400);
  }

  application.status = "withdrawn";
  await application.save();

  const count = await Application.countDocuments({
    post: application.post,
    status: { $ne: "withdrawn" },
  });
  await Post.findByIdAndUpdate(application.post, { $set: { applicationsCount: count } });

  res.status(200).json({
    success: true,
    message: "Application withdrawn",
  });
});

// GET /api/applications/posts/:postId  (Protected — student post owner only)
exports.getPostApplications = asyncHandler(async (req, res) => {
  const post = await findPost(req.params.postId);
  if (!post) throw new AppError("Tuition post not found", 404);
  if (post.userId !== req.user.userId) {
    throw new AppError("You do not have permission to view applications for this post", 403);
  }

  const { status } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 50);

  const filter = { post: post._id, status: { $ne: "withdrawn" } };
  if (status && ["pending", "shortlisted", "accepted", "rejected"].includes(status)) {
    filter.status = status;
  }

  const [applications, total] = await Promise.all([
    Application.find(filter).populate("tutor").sort({ createdAt: -1 }).skip(skip).limit(limit),
    Application.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    applications: applications.map((a) => formatApplicationForViewer(a, "student")),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// PATCH /api/applications/:applicationId/status  (Protected — student post owner only)
exports.updateApplicationStatus = asyncHandler(async (req, res) => {
  const { status, studentNote } = req.body;
  if (!["shortlisted", "accepted", "rejected"].includes(status)) {
    throw new AppError("Status must be 'shortlisted', 'accepted', or 'rejected'", 400);
  }

  const application = await Application.findById(req.params.applicationId).populate("tutor");
  if (!application) throw new AppError("Application not found", 404);
  if (application.studentUserId !== req.user.userId) {
    throw new AppError("You do not have permission to update this application", 403);
  }

  application.status = status;
  if (status === "accepted" && !application.acceptedAt) {
    application.acceptedAt = new Date();
  }
  if (studentNote !== undefined) application.studentNote = studentNote;
  await application.save();

  const statusMeta = {
    shortlisted: {
      type: "application_shortlisted",
      title: "You were shortlisted!",
      message: `A student shortlisted your application for tuition #${application.tuitionCode}.`,
    },
    accepted: {
      type: "application_accepted",
      title: "Match accepted — unlock contact",
      message: `Great news! The student accepted your application for tuition #${application.tuitionCode}. Unlock contact details to schedule your demo.`,
    },
    rejected: {
      type: "application_rejected",
      title: "Application update",
      message: `Your application for tuition #${application.tuitionCode} was not selected this time.`,
    },
  }[status];

  notifyUser({
    userId: application.tutorUserId,
    type: statusMeta.type,
    title: statusMeta.title,
    message: statusMeta.message,
    link: `/matches/${application._id}`,
    metadata: { applicationId: application._id, tuitionCode: application.tuitionCode, status },
    ctaLabel: status === "accepted" ? "Unlock Contact" : "View Application",
  });

  res.status(200).json({
    success: true,
    message:
      status === "accepted"
        ? "Tutor accepted! Waiting for tutor to unlock contact details and confirm the demo."
        : `Application marked as ${status}`,
    application: formatApplicationForViewer(application, "student"),
  });
});

// POST /api/applications/:applicationId/demo/propose  (Protected — matched & unlocked student or tutor)
exports.proposeDemo = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId);
  const { role } = ensureMatchParticipant(application, req.user.userId);

  if (application.status !== "accepted") {
    throw new AppError("Demo can only be scheduled for an accepted match", 400);
  }
  if (!application.contactUnlocked) {
    throw new AppError("Contact must be unlocked before scheduling a demo", 402);
  }

  const scheduledDate = new Date(req.body.scheduledAt);
  if (scheduledDate < new Date(Date.now() - 5 * 60 * 1000)) {
    throw new AppError("Demo date/time must be in the future", 400);
  }

  application.demo = {
    status: "proposed",
    proposedBy: role,
    scheduledAt: scheduledDate,
    mode: req.body.mode,
    meetingLinkOrLocation: req.body.meetingLinkOrLocation || "",
    note: req.body.note || "",
    studentConfirmed: role === "student",
    tutorConfirmed: role === "tutor",
    confirmedAt: undefined,
    completedAt: undefined,
    cancelledBy: "",
    cancelReason: "",
  };
  await application.save();

  const otherUserId = role === "student" ? application.tutorUserId : application.studentUserId;
  notifyUser({
    userId: otherUserId,
    type: "demo_proposed",
    title: "Demo class proposed",
    message: `A demo (${req.body.mode}) has been proposed for tuition #${application.tuitionCode} on ${scheduledDate.toLocaleString("en-IN")}. Please confirm or reschedule.`,
    link: `/matches/${application._id}`,
    metadata: { applicationId: application._id, tuitionCode: application.tuitionCode },
    ctaLabel: "Confirm Demo",
  });

  res.status(200).json({
    success: true,
    message: "Demo proposed. Waiting for the other party to confirm.",
    demo: application.demo,
  });
});

// POST /api/applications/:applicationId/demo/confirm  (Protected — confirms proposed demo)
exports.confirmDemo = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId);
  const { role } = ensureMatchParticipant(application, req.user.userId);

  if (!application.demo || application.demo.status !== "proposed") {
    throw new AppError("There is no pending demo proposal to confirm", 400);
  }

  if (role === "student") application.demo.studentConfirmed = true;
  if (role === "tutor") application.demo.tutorConfirmed = true;

  if (application.demo.studentConfirmed && application.demo.tutorConfirmed) {
    application.demo.status = "confirmed";
    application.demo.confirmedAt = new Date();
  }

  await application.save();

  if (application.demo.status === "confirmed") {
    const otherUserId = role === "student" ? application.tutorUserId : application.studentUserId;
    notifyUser({
      userId: otherUserId,
      type: "demo_confirmed",
      title: "Demo class confirmed!",
      message: `Both sides confirmed the demo for tuition #${application.tuitionCode}.`,
      link: `/matches/${application._id}`,
      metadata: { applicationId: application._id, tuitionCode: application.tuitionCode },
      ctaLabel: "View Match",
    });
  }

  res.status(200).json({
    success: true,
    message:
      application.demo.status === "confirmed"
        ? "Demo confirmed by both student and tutor!"
        : "Your confirmation is saved. Waiting for the other party.",
    demo: application.demo,
  });
});

// POST /api/applications/:applicationId/demo/complete  (Protected — marks demo completed)
exports.completeDemo = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId);
  ensureMatchParticipant(application, req.user.userId);

  if (!application.demo || application.demo.status !== "confirmed") {
    throw new AppError("Only a confirmed demo can be marked as completed", 400);
  }

  application.demo.status = "completed";
  application.demo.completedAt = new Date();
  await application.save();

  const { role } = ensureMatchParticipant(application, req.user.userId);
  const otherUserId = role === "student" ? application.tutorUserId : application.studentUserId;
  notifyUser({
    userId: otherUserId,
    type: "demo_completed",
    title: "Demo marked completed",
    message: `The demo for tuition #${application.tuitionCode} has been marked as completed.`,
    link: `/matches/${application._id}`,
    metadata: { applicationId: application._id, tuitionCode: application.tuitionCode },
  });

  res.status(200).json({
    success: true,
    message: "Demo marked as completed",
    demo: application.demo,
  });
});

// POST /api/applications/:applicationId/demo/cancel  (Protected — cancels demo)
exports.cancelDemo = asyncHandler(async (req, res) => {
  const application = await Application.findById(req.params.applicationId);
  const { role } = ensureMatchParticipant(application, req.user.userId);

  if (!application.demo || !["proposed", "confirmed"].includes(application.demo.status)) {
    throw new AppError("No active demo to cancel", 400);
  }

  application.demo.status = "cancelled";
  application.demo.cancelledBy = role;
  application.demo.cancelReason = req.body.reason || "";
  application.demo.studentConfirmed = false;
  application.demo.tutorConfirmed = false;
  await application.save();

  const otherUserId = role === "student" ? application.tutorUserId : application.studentUserId;
  notifyUser({
    userId: otherUserId,
    type: "demo_cancelled",
    title: "Demo cancelled",
    message: `The demo for tuition #${application.tuitionCode} was cancelled${req.body.reason ? `: ${req.body.reason}` : ""}.`,
    link: `/matches/${application._id}`,
    metadata: { applicationId: application._id, tuitionCode: application.tuitionCode },
  });

  res.status(200).json({
    success: true,
    message: "Demo cancelled",
    demo: application.demo,
  });
});

// POST /api/applications/:applicationId/report  (Protected — matched tutor reports fake/unreachable lead)
exports.reportBadMatch = asyncHandler(async (req, res) => {
  const { reason, description = "" } = req.body;
  const application = await Application.findById(req.params.applicationId);
  if (!application) throw new AppError("Application not found", 404);
  if (application.tutorUserId !== req.user.userId) {
    throw new AppError("Only the matched tutor can report this match", 403);
  }
  if (!application.contactUnlocked) {
    throw new AppError("Only unlocked matches can be reported", 400);
  }
  if (application.dispute?.status === "open") {
    throw new AppError("A dispute is already open for this match", 409);
  }
  if (application.dispute?.status === "resolved_replacement") {
    throw new AppError("A replacement unlock has already been granted for this match", 409);
  }

  // Demo cancellation after real contact/demo is NOT refundable/replaceable
  if (
    ["confirmed", "completed"].includes(application.demo?.status) &&
    ["wrong_number", "student_unresponsive"].includes(reason)
  ) {
    throw new AppError(
      "Cannot report unreachable/wrong number after a demo has already been confirmed or completed",
      400
    );
  }

  const windowHours = Number(process.env.DISPUTE_WINDOW_HOURS) > 0 ? Number(process.env.DISPUTE_WINDOW_HOURS) : 48;
  const unlockedAtMs = application.unlockedAt ? new Date(application.unlockedAt).getTime() : 0;
  if (unlockedAtMs && Date.now() - unlockedAtMs > windowHours * 60 * 60 * 1000) {
    throw new AppError(`Reporting window of ${windowHours} hours after unlock has expired`, 400);
  }

  application.dispute = {
    status: "open",
    reason,
    description: description.trim(),
    reportedAt: new Date(),
    resolvedAt: undefined,
    adminNote: "",
  };
  await application.save();

  res.status(200).json({
    success: true,
    message:
      "Report submitted. Once verified, you'll receive 1 free replacement unlock for your next accepted match.",
    dispute: application.dispute,
  });
});

// POST /api/applications/:applicationId/dispute/resolve  (Admin API key protected via requireAdminKey)
exports.resolveDispute = asyncHandler(async (req, res) => {
  const { decision, adminNote = "" } = req.body;
  const application = await Application.findById(req.params.applicationId);
  if (!application) throw new AppError("Application not found", 404);
  if (application.dispute?.status !== "open") {
    throw new AppError("There is no open dispute for this match", 400);
  }

  application.dispute.resolvedAt = new Date();
  application.dispute.adminNote = adminNote.trim();

  let freeUnlockReplacements;
  if (decision === "grant_replacement") {
    application.dispute.status = "resolved_replacement";
    const updatedTutor = await User.findOneAndUpdate(
      { userId: application.tutorUserId },
      { $inc: { freeUnlockReplacements: 1 } },
      { new: true }
    );
    freeUnlockReplacements = updatedTutor?.freeUnlockReplacements ?? 1;
  } else {
    application.dispute.status = "rejected";
  }

  await application.save();

  notifyUser({
    userId: application.tutorUserId,
    type: "dispute_resolved",
    title:
      decision === "grant_replacement"
        ? "Replacement unlock approved"
        : "Dispute update",
    message:
      decision === "grant_replacement"
        ? `Your report for tuition #${application.tuitionCode} was approved. You have 1 free replacement unlock for your next accepted match.`
        : `Your report for tuition #${application.tuitionCode} was reviewed and could not be approved${adminNote ? `: ${adminNote}` : ""}.`,
    link: `/matches/${application._id}`,
    metadata: { applicationId: application._id, decision },
  });

  res.status(200).json({
    success: true,
    message:
      decision === "grant_replacement"
        ? "Dispute resolved: 1 free replacement unlock granted to tutor"
        : "Dispute rejected",
    dispute: application.dispute,
    ...(freeUnlockReplacements !== undefined ? { tutorFreeUnlockReplacements: freeUnlockReplacements } : {}),
  });
});
