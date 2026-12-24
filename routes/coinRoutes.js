import express from "express";
import validate from "../middlewares/validate.js";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import requireVerifiedEmail from "../middlewares/requireVerifiedEmail.js";
import {
  createCheckoutSessionSchema,
  listTransactionsQuerySchema,
} from "../validators/coinValidators.js";
import {
  getCoinPackages,
  getCoinTransactions,
  createCheckoutSession,
} from "../controllers/coinController.js";

const router = express.Router();

router.get("/packages", getCoinPackages);

router.get(
  "/transactions",
  isAuthenticatedUser,
  validate(listTransactionsQuerySchema, "query"),
  getCoinTransactions,
);

router.post(
  "/checkout-session",
  isAuthenticatedUser,
  requireVerifiedEmail,
  validate(createCheckoutSessionSchema),
  createCheckoutSession,
);

export default router;
