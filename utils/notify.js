const Notification = require("../models/Notification");
const User = require("../models/User");
const { sendEmail, buildEmailTemplate } = require("./mailer");

const notifyUser = async ({
  userId,
  user = null,
  type,
  title,
  message,
  link = "",
  metadata = {},
  email = true,
  ctaLabel = "Open Seekshak.com",
}) => {
  try {
    const recipient = user || (await User.findOne({ userId }).select("_id userId email name"));
    if (!recipient) return null;

    const notification = await Notification.create({
      recipient: recipient._id,
      recipientUserId: recipient.userId,
      type,
      title,
      message,
      link,
      metadata,
    });

    if (email && recipient.email) {
      const baseUrl = (process.env.CLIENT_URL || "https://seekshak.com").replace(/\/$/, "");
      const ctaUrl = link ? `${baseUrl}${link.startsWith("/") ? "" : "/"}${link}` : baseUrl;
      sendEmail({
        to: recipient.email,
        subject: `${title} — Seekshak.com`,
        html: buildEmailTemplate({ title, message, ctaLabel, ctaUrl }),
      }).catch((err) => {
        console.warn("Notification email failed:", err.message);
      });
    }

    return notification;
  } catch (err) {
    console.warn("Notification creation failed:", err.message);
    return null;
  }
};

module.exports = { notifyUser };
