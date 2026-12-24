import { AppError } from "./errors.js";

const requireVerifiedEmail = (req, res, next) => {
  if (!req.user) {
    return next(
      new AppError(
        "Authentication required before checking email verification.",
        401,
        "UNAUTHENTICATED",
      ),
    );
  }

  if (!req.user.isEmailVerified) {
    return next(
      new AppError(
        "Please verify your email address before trading, bidding, or topping up coins.",
        403,
        "EMAIL_NOT_VERIFIED",
      ),
    );
  }

  next();
};

export default requireVerifiedEmail;
