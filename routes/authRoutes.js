import express from "express";
import validate from "../middlewares/validate.js";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from "../validators/authValidators.js";
import {
  registerUser,
  verifyEmail,
  resendVerification,
  loginUser,
  logoutUser,
  getMe,
} from "../controllers/authController.js";

const router = express.Router();

router.post("/register", validate(registerSchema), registerUser);
router.post("/verify-email", validate(verifyEmailSchema), verifyEmail);
router.post(
  "/resend-verification",
  validate(resendVerificationSchema),
  resendVerification,
);
router.post("/login", validate(loginSchema), loginUser);
router.post("/logout", logoutUser);
router.get("/me", isAuthenticatedUser, getMe);

export default router;
