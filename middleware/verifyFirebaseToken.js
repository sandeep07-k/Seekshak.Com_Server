const { admin, isFirebaseConfigured } = require("../config/firebase");
const { normalizePhone } = require("../utils/helpers");

const verifyFirebaseToken = async (req, res, next) => {
  if (!isFirebaseConfigured) {
    return res.status(503).json({
      success: false,
      message: "Firebase authentication is not configured on this server",
    });
  }

  const authHeader = req.header("Authorization");
  const headerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const token = headerToken || req.body?.firebaseToken;

  if (!token) {
    return res.status(401).json({ success: false, message: "Missing Firebase ID token" });
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.firebaseUid = decodedToken.uid;
    req.phone = decodedToken.phone_number ? normalizePhone(decodedToken.phone_number) : undefined;
    req.firebaseEmail = decodedToken.email ? decodedToken.email.toLowerCase() : undefined;

    if (!req.phone && !req.firebaseEmail) {
      return res.status(400).json({
        success: false,
        message: "Verified phone number or email not found in Firebase token",
      });
    }

    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired Firebase token",
    });
  }
};

module.exports = verifyFirebaseToken;
