import crypto from "crypto";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import User from "../models/User.js";
import CoinTransaction from "../models/CoinTransaction.js";
import { sendVerificationEmail } from "../utils/sendEmail.js";

const getSignupBonusCoins = () => {
  const parsed = Number(process.env.SIGNUP_BONUS_COINS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 100;
};

const getEmailVerifyExpiresMinutes = () => {
  const parsed = Number(process.env.EMAIL_VERIFY_EXPIRES_MINUTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
};

const issueEmailVerificationToken = (user) => {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

  const expiresMinutes = getEmailVerifyExpiresMinutes();
  user.emailVerificationTokenHash = tokenHash;
  user.emailVerificationExpires = new Date(
    Date.now() + expiresMinutes * 60 * 1000,
  );

  return { rawToken, expiresMinutes };
};

const buildVerificationUrl = (rawToken) => {
  const baseClientUrl = (
    process.env.CLIENT_URL || "http://localhost:5173"
  ).replace(/\/+$/, "");
  return `${baseClientUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
};

const sendTokenResponse = (user, statusCode, res, extraPayload = {}) => {
  const token = user.getJwtToken();
  const cookieDays = Number(process.env.COOKIE_EXPIRES_TIME) || 7;
  const isProduction = process.env.NODE_ENV === "production";

  res.cookie("token", token, {
    expires: new Date(Date.now() + cookieDays * 24 * 60 * 60 * 1000),
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });

  const safeUser = user.toObject ? user.toObject() : { ...user };
  delete safeUser.password;
  delete safeUser.emailVerificationTokenHash;
  delete safeUser.emailVerificationExpires;

  return res.status(statusCode).json({
    ok: true,
    token,
    user: safeUser,
    ...extraPayload,
  });
};

// POST /api/auth/register
export const registerUser = catchAsyncErrors(async (req, res, next) => {
  const { name, email, password, address } = req.body;

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    return next(
      new AppError(
        "An account with this email already exists.",
        409,
        "EMAIL_ALREADY_EXISTS",
      ),
    );
  }

  const signupBonus = getSignupBonusCoins();
  const user = new User({
    name,
    email,
    password,
    ...(address ? { address } : {}),
    coinBalance: signupBonus,
    heldCoins: 0,
    isEmailVerified: false,
  });

  const { rawToken, expiresMinutes } = issueEmailVerificationToken(user);
  await user.save();

  if (signupBonus > 0) {
    await CoinTransaction.create({
      userId: user._id,
      type: "SIGNUP_BONUS",
      amount: signupBonus,
      balanceAfter: user.coinBalance,
      heldAfter: user.heldCoins,
      referenceId: user._id.toString(),
      description: "Welcome bonus coins upon registration",
    });
  }

  const verificationUrl = buildVerificationUrl(rawToken);
  let emailSent = true;

  try {
    await sendVerificationEmail({
      to: user.email,
      name: user.name,
      verificationUrl,
      rawToken,
      expiresMinutes,
    });
  } catch (err) {
    emailSent = false;
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[Auth Register] Verification email could not be sent:",
        err.message,
      );
    }
  }

  return sendTokenResponse(user, 201, res, {
    message: emailSent
      ? "Account created! Check your email to verify your address."
      : "Account created, though verification email delivery needs SMTP configuration.",
    emailVerificationRequired: true,
    ...(process.env.NODE_ENV !== "production"
      ? { devVerificationToken: rawToken }
      : {}),
  });
});

// POST /api/auth/verify-email
export const verifyEmail = catchAsyncErrors(async (req, res, next) => {
  const { token } = req.body;

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  const user = await User.findOne({
    emailVerificationTokenHash: tokenHash,
    emailVerificationExpires: { $gt: new Date() },
  }).select("+emailVerificationTokenHash +emailVerificationExpires");

  if (!user) {
    return next(
      new AppError(
        "Verification token is invalid or has expired.",
        400,
        "INVALID_OR_EXPIRED_VERIFICATION_TOKEN",
      ),
    );
  }

  user.isEmailVerified = true;
  user.emailVerificationTokenHash = undefined;
  user.emailVerificationExpires = undefined;
  await user.save();

  return res.status(200).json({
    ok: true,
    message: "Email address verified successfully.",
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
      coinBalance: user.coinBalance,
      heldCoins: user.heldCoins,
    },
  });
});

// POST /api/auth/resend-verification
export const resendVerification = catchAsyncErrors(async (req, res, next) => {
  let targetUser = null;

  if (req.user) {
    targetUser = await User.findById(req.user._id).select(
      "+emailVerificationTokenHash +emailVerificationExpires",
    );
  } else if (req.body.email) {
    targetUser = await User.findOne({ email: req.body.email }).select(
      "+emailVerificationTokenHash +emailVerificationExpires",
    );
  } else {
    return next(
      new AppError(
        "Please provide an email address or sign in to resend verification.",
        400,
        "EMAIL_REQUIRED",
      ),
    );
  }

  if (!targetUser) {
    return res.status(200).json({
      ok: true,
      message:
        "If an unverified account matches that email, a new verification link has been sent.",
    });
  }

  if (targetUser.isSuspended) {
    return next(
      new AppError(
        "This account has been suspended.",
        403,
        "ACCOUNT_SUSPENDED",
      ),
    );
  }

  if (targetUser.isEmailVerified) {
    return res.status(200).json({
      ok: true,
      message: "Email address is already verified.",
      isEmailVerified: true,
    });
  }

  const { rawToken, expiresMinutes } = issueEmailVerificationToken(targetUser);
  await targetUser.save();

  const verificationUrl = buildVerificationUrl(rawToken);
  await sendVerificationEmail({
    to: targetUser.email,
    name: targetUser.name,
    verificationUrl,
    rawToken,
    expiresMinutes,
  });

  return res.status(200).json({
    ok: true,
    message: "A new verification email has been sent.",
    ...(process.env.NODE_ENV !== "production"
      ? { devVerificationToken: rawToken }
      : {}),
  });
});

// POST /api/auth/login
export const loginUser = catchAsyncErrors(async (req, res, next) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select("+password");
  if (!user) {
    return next(
      new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS"),
    );
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    return next(
      new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS"),
    );
  }

  if (user.isSuspended) {
    return next(
      new AppError(
        "Your account has been suspended. Please contact support.",
        403,
        "ACCOUNT_SUSPENDED",
      ),
    );
  }

  return sendTokenResponse(user, 200, res, {
    message: "Logged in successfully.",
  });
});

// POST /api/auth/logout
export const logoutUser = catchAsyncErrors(async (req, res) => {
  const isProduction = process.env.NODE_ENV === "production";

  res.cookie("token", "", {
    expires: new Date(0),
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });

  return res.status(200).json({
    ok: true,
    message: "Logged out successfully.",
  });
});

// GET /api/auth/me
export const getMe = catchAsyncErrors(async (req, res) => {
  return res.status(200).json({
    ok: true,
    user: req.user,
  });
});
