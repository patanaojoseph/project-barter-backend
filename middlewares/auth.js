import jwt from "jsonwebtoken";
import catchAsyncErrors from "./catchAsyncErrors.js";
import { AppError } from "./errors.js";
import User from "../models/User.js";

// GATEWAY 1: Verify user authentication state via cookie or Bearer token
export const isAuthenticatedUser = catchAsyncErrors(async (req, res, next) => {
  let token;

  if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer ")
  ) {
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) {
    return next(
      new AppError(
        "Login session not found. Please log in to access Project Barter.",
        401,
        "UNAUTHENTICATED",
      ),
    );
  }

  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  const user = await User.findById(decoded.id);

  if (!user) {
    return next(
      new AppError(
        "User account associated with this token no longer exists.",
        401,
        "USER_NOT_FOUND",
      ),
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

  req.user = user;
  next();
});

// GATEWAY 2: Role-Based Access Control (e.g., authorizeRoles("admin"))
export const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(
        new AppError(
          "Authentication required before checking role permissions.",
          401,
          "UNAUTHENTICATED",
        ),
      );
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Role '${req.user.role}' is not permitted to perform this action.`,
          403,
          "FORBIDDEN_ROLE",
        ),
      );
    }

    next();
  };
};
