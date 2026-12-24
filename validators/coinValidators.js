import { z } from "zod";

export const createCheckoutSessionSchema = z.object({
  packageId: z.string().trim().min(1).optional(),
  coins: z
    .number()
    .int("Coins must be a whole integer")
    .min(10, "Minimum top-up is 10 coins")
    .max(50000, "Maximum top-up per transaction is 50,000 coins")
    .optional(),
});

export const listTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z
    .enum([
      "SIGNUP_BONUS",
      "TOP_UP",
      "BID_HOLD",
      "BID_RELEASE",
      "TRADE_FEE",
      "REWARD",
    ])
    .optional(),
});
