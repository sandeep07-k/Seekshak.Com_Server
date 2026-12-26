const { z } = require("zod");

const roleSchema = z.enum(["student", "tutor"], {
  errorMap: () => ({ message: "Role must be 'student' or 'tutor'" }),
});

const emailRegisterSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("Please provide a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
  role: roleSchema,
  phone: z.string().trim().optional(),
});

const emailLoginSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address"),
  password: z.string().min(1, "Password is required"),
});

const firebaseSignupSchema = z.object({
  role: roleSchema,
  name: z.string().trim().max(80).optional(),
  email: z.string().trim().email("Invalid email").optional().or(z.literal("")),
  firebaseToken: z.string().optional(),
});

const firebaseLoginSchema = z.object({
  role: roleSchema.optional(),
  firebaseToken: z.string().optional(),
});

const sendEmailOtpSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address"),
  purpose: z.enum(["verify_email", "login", "reset_password"]).optional(),
});

const verifyEmailOtpSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address"),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  purpose: z.enum(["verify_email", "login", "reset_password"]).optional(),
});

const locationUpdateSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  sublocality: z.string().trim().max(120).optional(),
  area: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  country: z.string().trim().max(120).optional(),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().max(20).optional(),
  sublocality: z.string().trim().max(120).optional(),
  area: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  country: z.string().trim().max(120).optional(),
  approxArea: z.string().trim().max(200).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  studentProfile: z
    .object({
      gradeClass: z.string().trim().max(60).optional(),
      educationBoard: z.string().trim().max(60).optional(),
      schoolName: z.string().trim().max(120).optional(),
      preferredSubjects: z.array(z.string().trim().max(60)).max(20).optional(),
      preferredMode: z.enum(["online", "offline", "both", ""]).optional(),
      learningGoals: z.string().trim().max(500).optional(),
    })
    .optional(),
  tutorProfile: z
    .object({
      headline: z.string().trim().max(120).optional(),
      bio: z.string().trim().max(1500).optional(),
      subjects: z.array(z.string().trim().max(60)).max(30).optional(),
      classesTaught: z.array(z.string().trim().max(60)).max(25).optional(),
      educationBoards: z.array(z.string().trim().max(60)).max(15).optional(),
      qualifications: z.array(z.string().trim().max(120)).max(15).optional(),
      experienceYears: z.coerce.number().min(0).max(60).optional(),
      hourlyFee: z.coerce.number().min(0).max(100000).optional(),
      monthlyFee: z.coerce.number().min(0).max(500000).optional(),
      teachingMode: z.enum(["online", "offline", "both", ""]).optional(),
      gender: z.enum(["male", "female", "other", ""]).optional(),
      languages: z.array(z.string().trim().max(40)).max(15).optional(),
      availability: z.string().trim().max(200).optional(),
      isAvailable: z.boolean().optional(),
    })
    .optional(),
});

const createPostSchema = z.object({
  title: z.string().trim().max(140).optional(),
  className: z.string().trim().max(80).optional(),
  subject: z.string().trim().max(200).optional(),
  subjects: z.array(z.string().trim().max(60)).max(15).optional(),
  educationBoard: z.string().trim().max(80).optional(),
  fee: z.union([z.string(), z.number()]).optional(),
  feeAmount: z.coerce.number().min(0).max(500000).optional(),
  feeType: z.enum(["monthly", "hourly", "negotiable"]).optional(),
  classSchedule: z.string().trim().max(120).optional(),
  classTiming: z.string().trim().max(120).optional(),
  gender: z.string().trim().max(40).optional(),
  demoClassDate: z.string().trim().max(60).optional(),
  modeOfClass: z.enum(["online", "offline", "home", "both"]).optional(),
  qualification: z.string().trim().max(200).optional(),
  specialReq: z.string().trim().max(1000).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  sublocality: z.string().trim().max(120).optional(),
  area: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  country: z.string().trim().max(120).optional(),
});

const updatePostStatusSchema = z.object({
  status: z.enum(["active", "paused", "filled"]),
});

const applyPostSchema = z.object({
  message: z.string().trim().max(1000).optional(),
  proposedFee: z.coerce.number().min(0).max(500000).optional(),
  demoRequestedDate: z.string().trim().max(60).optional(),
});

const updateApplicationStatusSchema = z.object({
  status: z.enum(["shortlisted", "accepted", "rejected"]),
  studentNote: z.string().trim().max(500).optional(),
});

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  postId: z.string().trim().optional(),
});

const verifyUnlockPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1, "Order ID is required"),
  razorpay_payment_id: z.string().trim().min(1, "Payment ID is required"),
  razorpay_signature: z.string().trim().optional(),
});

const proposeDemoSchema = z.object({
  scheduledAt: z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Please provide a valid date and time for the demo",
  }),
  mode: z.enum(["online", "offline", "home"]),
  meetingLinkOrLocation: z.string().trim().max(500).optional(),
  note: z.string().trim().max(500).optional(),
});

const cancelDemoSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

const reportMatchSchema = z.object({
  reason: z.enum([
    "wrong_number",
    "student_unresponsive",
    "student_cancelled_before_contact",
    "duplicate_post",
    "other",
  ]),
  description: z.string().trim().max(500).optional(),
});

const resolveDisputeSchema = z.object({
  decision: z.enum(["grant_replacement", "reject"]),
  adminNote: z.string().trim().max(500).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address"),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email("Please provide a valid email address"),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(100),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(100),
});

const kycReviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  rejectionReason: z.string().trim().max(300).optional(),
  adminNote: z.string().trim().max(500).optional(),
});

const adminUserStatusSchema = z.object({
  isActive: z.boolean(),
});

const adminPostStatusSchema = z.object({
  status: z.enum(["active", "paused", "filled", "expired"]),
});

module.exports = {
  emailRegisterSchema,
  emailLoginSchema,
  firebaseSignupSchema,
  firebaseLoginSchema,
  sendEmailOtpSchema,
  verifyEmailOtpSchema,
  locationUpdateSchema,
  updateProfileSchema,
  createPostSchema,
  updatePostStatusSchema,
  applyPostSchema,
  updateApplicationStatusSchema,
  reviewSchema,
  verifyUnlockPaymentSchema,
  proposeDemoSchema,
  cancelDemoSchema,
  reportMatchSchema,
  resolveDisputeSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  kycReviewSchema,
  adminUserStatusSchema,
  adminPostStatusSchema,
};
