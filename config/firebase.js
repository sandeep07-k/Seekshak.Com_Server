const fs = require("fs");
const path = require("path");
const admin = require("firebase-admin");

let isFirebaseConfigured = false;

const loadServiceAccount = () => {
  // Option 1: Path to service account JSON file
  if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const resolved = path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
    if (fs.existsSync(resolved)) {
      return JSON.parse(fs.readFileSync(resolved, "utf8"));
    }
    console.warn(`FIREBASE_SERVICE_ACCOUNT_PATH not found: ${resolved}`);
  }

  // Option 2: Environment variables (snake_case matching existing .env setup)
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.project_id;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY || process.env.private_key;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || process.env.client_email;

  if (projectId && privateKey && clientEmail) {
    return {
      projectId,
      privateKeyId: process.env.FIREBASE_PRIVATE_KEY_ID || process.env.private_key_id,
      privateKey: privateKey.replace(/\\n/g, "\n"),
      clientEmail,
      clientId: process.env.FIREBASE_CLIENT_ID || process.env.client_id,
      authUri: process.env.auth_uri,
      tokenUri: process.env.token_uri,
      authProviderX509CertUrl: process.env.auth_provider_x509_cert_url,
      clientX509CertUrl: process.env.client_x509_cert_url,
      universeDomain: process.env.universe_domain,
    };
  }

  return null;
};

if (!admin.apps.length) {
  const serviceAccount = loadServiceAccount();
  if (serviceAccount) {
    try {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      isFirebaseConfigured = true;
      console.log("Firebase Admin initialized");
    } catch (error) {
      console.error("Firebase Admin initialization failed:", error.message);
    }
  } else {
    console.warn(
      "Firebase Admin not configured. Phone OTP endpoints will return 503 until Firebase credentials are set."
    );
  }
} else {
  isFirebaseConfigured = true;
}

module.exports = { admin, isFirebaseConfigured };
