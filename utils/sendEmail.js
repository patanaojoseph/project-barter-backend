import nodemailer from "nodemailer";
import { AppError } from "../middlewares/errors.js";

const createTransporter = () => {
  const host = process.env.EMAIL_HOST;
  const port = Number(process.env.EMAIL_PORT) || 587;
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;

  if (!host || !user || !pass) {
    throw new AppError(
      "Email service is not configured. Please set EMAIL_HOST, EMAIL_USER, and EMAIL_PASS.",
      500,
      "EMAIL_CONFIG_MISSING",
    );
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
  });
};

/**
 * Sends an email via Nodemailer.
 * @param {Object} options
 * @param {string} options.to
 * @param {string} options.subject
 * @param {string} options.text
 * @param {string} options.html
 */
export const sendEmail = async ({ to, subject, text, html }) => {
  const transporter = createTransporter();

  const mailOptions = {
    from:
      process.env.EMAIL_FROM || '"Project Barter <no-reply@projectbarter.app>"',
    to,
    subject,
    text,
    html,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    return info;
  } catch (error) {
    throw new AppError(
      `Failed to send email: ${error.message}`,
      502,
      "EMAIL_SEND_FAILED",
    );
  }
};

/**
 * Sends an email verification link/token to a newly registered or unverified user.
 */
export const sendVerificationEmail = async ({
  to,
  name,
  verificationUrl,
  rawToken,
  expiresMinutes = Number(process.env.EMAIL_VERIFY_EXPIRES_MINUTES) || 60,
}) => {
  const safeName = name || "Trader";
  const subject = "Verify your email for Project Barter";

  const text = [
    `Hi ${safeName},`,
    "",
    "Welcome to Project Barter! Please verify your email address to unlock trade proposals, auction bidding, and coin top-ups.",
    `Verification link: ${verificationUrl}`,
    `Verification token: ${rawToken}`,
    `This link and token expire in ${expiresMinutes} minutes.`,
  ].join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px;">
      <h2 style="margin-bottom: 8px;">Verify your Project Barter account</h2>
      <p>Hi ${safeName},</p>
      <p>Thanks for joining <strong>Project Barter</strong>. Click the button below to verify your email address:</p>
      <p style="margin: 24px 0;">
        <a
          href="${verificationUrl}"
          style="background-color: #111827; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: 600;"
        >
          Verify Email Address
        </a>
      </p>
      <p style="font-size: 14px; color: #4b5563;">
        If the button doesn't open, copy and paste this link into your browser:<br />
        <a href="${verificationUrl}" style="color: #2563eb; word-break: break-all;">${verificationUrl}</a>
      </p>
      <p style="font-size: 13px; color: #4b5563;">
        Or use this verification token directly in the app: <code>${rawToken}</code>
      </p>
      <p style="font-size: 12px; color: #6b7280;">
        This link and token expire in ${expiresMinutes} minutes. If you did not create an account, you can ignore this email.
      </p>
    </div>
  `;

  return sendEmail({ to, subject, text, html });
};

export default sendEmail;
