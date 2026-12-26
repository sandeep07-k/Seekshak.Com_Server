# Seekshak.com Backend API

REST API backend for **Seekshak.com** — connecting **students** and **tutors** (institute module intentionally excluded for now).

## Setup

```bash
npm install
cp .env.example .env
# Fill in MONGO_URI, JWT_SECRET, and optional EMAIL_* / FIREBASE_* values
npm run dev
```

Health check: `GET /api/health`

## Authentication
- Supports **both** `Authorization: Bearer <token>` header and `httpOnly` cookie (`seekshak_token`) for seamless web + mobile auth.
- Supports **Email + Password** signup/login for web AND **Firebase Phone OTP** signup/login.
- Roles: `student` (`std_XXXXXX`) and `tutor` (`tut_XXXXXX`).

## API Endpoints

### Health
- `GET /api/health`

### Auth (`/api/auth`)
- `POST /api/auth/register` — Email + password signup (`name`, `email`, `password`, `role`, optional `phone`)
- `POST /api/auth/login-email` — Email + password login (`email`, `password`)
- `POST /api/auth/signup` — Firebase phone OTP signup (requires Firebase ID token)
- `POST /api/auth/login` — Firebase phone OTP login (requires Firebase ID token)
- `GET /api/auth/get-role` — Get role + token for verified phone (requires Firebase ID token)
- `POST /api/auth/logout` — Clear session cookie
- `GET /api/auth/me` — Current authenticated user profile
- `GET /api/auth/check-user?phone=&email=` — Check account availability
- `POST /api/auth/forgot-password` — Request 6-digit password reset OTP (generic response prevents enumeration)
- `POST /api/auth/reset-password` — Reset password using email + 6-digit OTP
- `POST /api/auth/change-password` — Change password while logged in

### Admin Dashboard (`/api/admin`, requires `x-admin-key` header)
- `GET /api/admin/overview` — Live KPIs (users, posts, matches, demos, pending KYC, open disputes, revenue)
- `GET /api/admin/users` — Search/filter users (`role`, `isVerified`, `isActive`, `kycStatus`, `q`, `page`, `limit`)
- `PATCH /api/admin/users/:userId/status` — Suspend or reactivate user (`{ isActive: boolean }`)
- `GET /api/admin/posts` — Search/filter all tuition posts (`status`, `city`, `userId`, `q`)
- `PATCH /api/admin/posts/:postId/status` — Moderate post (`active` / `paused` / `filled` / `expired`)
- `GET /api/admin/payments` — Payment ledger + filtered revenue total (`status`, `provider`, `payerUserId`)
- `GET /api/admin/disputes` — Dispute queue (`?status=open|resolved_replacement|rejected|all`)

### Tutor Verification / KYC (`/api/kyc`)
- `POST /api/kyc/submit` — Tutor uploads private documents (`idFront` required, optional `idBack`, `qualificationProof`; JPG/PNG/WebP/PDF ≤ 5MB) + `idType` + optional `idLast4`
- `GET /api/kyc/me` — Own KYC status & uploaded document metadata
- `GET /api/kyc/me/documents/:docType` — Securely view own private document
- `GET /api/kyc/admin/list` — Admin (`x-admin-key`) lists submissions (`?status=pending`)
- `GET /api/kyc/admin/:tutorUserId/documents/:docType` — Admin securely views private document
- `POST /api/kyc/admin/:tutorUserId/review` — Admin approves (sets `User.isVerified = true` badge) or rejects with reason; notifies tutor

### Notifications (`/api/notifications`)
- `GET /api/notifications` — List notifications + `unreadCount` (`?unreadOnly=true`, `page`, `limit`)
- `GET /api/notifications/unread-count` — Lightweight unread badge count
- `PATCH /api/notifications/:id/read` — Mark notification as read
- `PATCH /api/notifications/read-all` — Mark all notifications as read
- `DELETE /api/notifications/:id` — Delete notification

### Email OTP (`/api/email`)
- `POST /api/email/send-email-otp` — Send 6-digit hashed OTP (10 min expiry)
- `POST /api/email/verify-email-otp` — Verify OTP (max 5 attempts; sets `emailVerified` when logged in)

### Users & Tutor Directory (`/api/user`)
- `GET /api/user/profile` — Get own profile (auth required)
- `PUT /api/user/update` — Update own profile & role-specific `studentProfile` / `tutorProfile` (auth required)
- `DELETE /api/user/me` — Delete own account (anonymizes PII if paid/unlocked audit records exist)
- `GET /api/user/tutors` — Search/filter tutors (`q`, `subject`, `classLevel`, `board`, `city`, `mode`, `gender`, `minFee`, `maxFee`, `lat`, `lon`, `radiusKm`, `sort`, `page`, `limit`)
- `GET /api/user/tutors/:userId` — Public tutor profile + recent reviews
- `GET /api/user/tutors/:userId/reviews` — Paginated tutor reviews
- `POST /api/user/tutors/:userId/reviews` — Create/update review (student only)

### Profile Image (`/api/image`)
- `POST /api/image/upload-profile` — Upload JPG/PNG/WebP/GIF up to 5MB under field `profileImage` (uses **Cloudinary** when `CLOUDINARY_*` keys are set, with automatic local disk fallback)
- `DELETE /api/image/remove-profile` (and `POST` legacy alias) — Remove own profile image (auth required)

### Location (`/api/location`)
- `POST /api/location/update` — Save coordinates + address (syncs `Location` & `User`, auth required)
- `GET /api/location/nearby` — Nearby tutors (`lat`, `lon`, `radiusKm`, `subject`, `mode`, `page`, `limit`, auth required)

### Tuition Posts (`/api/posts` & `/api/tuitions`)
- `GET /api/posts` — Public search/filter active posts (`q`, `subject`, `className`, `educationBoard`, `city`, `area`, `modeOfClass`, `gender`, `minFee`, `maxFee`, `status`, `sort`, `page`, `limit`)
- `GET /api/tuitions/nearby-posts` — Geospatial search (`lat`, `lon`, `radiusKm`, `subject`, `className`, `modeOfClass`, `page`, `limit`)
- `GET /api/posts/my-posts` — Authenticated student's own posts (`status`, `page`, `limit`)
- `GET /api/posts/:identifier` — Post detail by Mongo `_id` or numeric `tuitionCode`
- `POST /api/posts` — Create tuition post (student only)
- `PUT /api/posts/:postId` — Update own post (also `/update-post/:postId`)
- `PATCH /api/posts/:postId/status` — Set `active`, `paused`, or `filled` (also `POST /reactivate-post/:postId`, `POST /mark-filled/:postId`)
- `DELETE /api/posts/:postId` — Delete own post and its bookmarks/applications (also `/delete-post/:postId`)

### Applications, Pay-Per-Unlock & Demo Confirmation (`/api/applications`)
- `POST /api/applications/posts/:postId/apply` — Tutor applies to active post (**free**)
- `GET /api/applications/my-applications` — Tutor lists submitted applications (contact hidden until unlocked)
- `GET /api/applications/posts/:postId` — Student post owner views applicants (contact hidden until unlocked)
- `GET /api/applications/:applicationId` — Match detail for student or tutor (reveals contacts once `contactUnlocked: true`)
- `PATCH /api/applications/:applicationId/status` — Student post owner sets `shortlisted`, `accepted`, or `rejected`
- `DELETE /api/applications/:applicationId` — Tutor withdraws own un-unlocked application
- `POST /api/applications/:applicationId/unlock/order` — Tutor creates direct unlock payment order (auto-unlocks free if `FIRST_UNLOCK_FREE=true` on 1st match)
- `POST /api/applications/:applicationId/unlock/verify` — Verify payment signature & unlock both parties' phone/email
- `POST /api/applications/:applicationId/demo/propose` — Student or tutor proposes demo date/time & mode (requires unlocked contact)
- `POST /api/applications/:applicationId/demo/confirm` — Other party confirms demo (becomes `confirmed` when both confirm)
- `POST /api/applications/:applicationId/demo/complete` — Mark confirmed demo as completed
- `POST /api/applications/:applicationId/demo/cancel` — Cancel proposed/confirmed demo
- `POST /api/applications/:applicationId/report` — Tutor reports fake/unreachable lead within `DISPUTE_WINDOW_HOURS` (48h)
- `POST /api/applications/:applicationId/dispute/resolve` — Admin (`x-admin-key`) grants 1 free replacement unlock or rejects dispute

*(Note: Normal demo cancellations after contact are non-refundable because Seekshak's fee covers the matching/connection service. Posts with unlocked matches cannot be hard-deleted — mark them `filled` or `paused` instead.)*

### Payments (`/api/payments`)
- `GET /api/payments/config` — Public checkout config (`provider`, `unlockPriceInr`, `firstUnlockFree`, `razorpayKeyId`)
- `POST /api/payments/webhook/razorpay` — Idempotent Razorpay webhook with raw-body HMAC-SHA256 verification
- `GET /api/payments/my-payments` — Tutor payment receipts history

### Saved Posts (`/api/saved`)
- `GET /api/saved` — List bookmarked posts
- `POST /api/saved/:postId` — Bookmark a post
- `DELETE /api/saved/:postId` — Remove bookmark
