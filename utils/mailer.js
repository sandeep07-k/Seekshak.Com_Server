const nodemailer = require("nodemailer");

let transporter = null;

const isEmailConfigured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);

const getTransporter = () => {
  if (!isEmailConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: process.env.EMAIL_SERVICE || "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }
  return transporter;
};

const sendEmail = async ({ to, subject, html, text }) => {
  const mailer = getTransporter();
  if (!mailer) {
    return { sent: false, reason: "email_not_configured" };
  }

  const fromName = process.env.EMAIL_FROM_NAME || "Seekshak.com";
  await mailer.sendMail({
    from: `"${fromName}" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    html,
    ...(text ? { text } : {}),
  });
  return { sent: true };
};

const buildEmailTemplate = ({ title, message, ctaLabel, ctaUrl }) => {
  const safeUrl = ctaUrl || process.env.CLIENT_URL || "https://seekshak.com";
  return `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #1f2937;">
      <div style="padding: 16px 0; border-bottom: 1px solid #e5e7eb;">
        <strong style="font-size: 18px; color: #2563eb;">Seekshak.com</strong>
      </div>
      <h2 style="font-size: 20px; margin: 20px 0 10px;">${title}</h2>
      <p style="font-size: 15px; line-height: 1.5; color: #374151;">${message}</p>
      ${
        ctaLabel
          ? `<div style="margin: 24px 0;">
               <a href="${safeUrl}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: bold;">${ctaLabel}</a>
             </div>`
          : ""
      }
      <p style="font-size: 12px; color: #6b7280; margin-top: 28px; border-top: 1px solid #e5e7eb; padding-top: 12px;">
        You received this email because of activity on your Seekshak.com account.
      </p>
    </div>
  `;
};

module.exports = {
  isEmailConfigured,
  sendEmail,
  buildEmailTemplate,
};
