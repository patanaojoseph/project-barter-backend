import Stripe from "stripe";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import User from "../models/User.js";
import CoinTransaction from "../models/CoinTransaction.js";

const COIN_PACKAGES = [
  {
    id: "starter_100",
    name: "Starter Pack",
    coins: 100,
    amountCents: 199, // $1.99
  },
  {
    id: "trader_500",
    name: "Trader Bundle",
    coins: 500,
    amountCents: 899, // $8.99
  },
  {
    id: "pro_1200",
    name: "Auction Pro Pack",
    coins: 1200,
    amountCents: 1999, // $19.99
  },
  {
    id: "vault_3000",
    name: "Vault Mega Pack",
    coins: 3000,
    amountCents: 4499, // $44.99
  },
];

const getStripeClient = () => {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || secretKey.startsWith("sk_test_replace_with_")) {
    throw new AppError(
      "Stripe secret key is not configured.",
      500,
      "STRIPE_CONFIG_MISSING",
    );
  }
  return new Stripe(secretKey);
};

const resolvePackageOrCoins = ({ packageId, coins }) => {
  if (packageId) {
    const found = COIN_PACKAGES.find((pkg) => pkg.id === packageId);
    if (!found) {
      throw new AppError(
        "Invalid coin package selected.",
        400,
        "INVALID_COIN_PACKAGE",
      );
    }
    return found;
  }

  if (typeof coins === "number" && Number.isInteger(coins) && coins >= 10) {
    // 2 cents per coin (e.g., 100 coins = $2.00 / 200 cents)
    return {
      id: `custom_${coins}`,
      name: `${coins} Barter Coins`,
      coins,
      amountCents: coins * 2,
    };
  }

  throw new AppError(
    "Provide a valid packageId or integer coins amount (minimum 10).",
    400,
    "INVALID_TOP_UP_REQUEST",
  );
};

// GET /api/coins/packages
export const getCoinPackages = catchAsyncErrors(async (req, res) => {
  const currency = (process.env.STRIPE_CURRENCY || "usd").toLowerCase();

  return res.status(200).json({
    ok: true,
    currency,
    packages: COIN_PACKAGES.map((pkg) => ({
      ...pkg,
      currency,
      priceFormatted: `${(pkg.amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`,
    })),
  });
});

// GET /api/coins/transactions
export const getCoinTransactions = catchAsyncErrors(async (req, res) => {
  const { page, limit, type } = req.query;
  const filter = { userId: req.user._id };

  if (type) {
    filter.type = type;
  }

  const skip = (page - 1) * limit;

  const [transactions, total] = await Promise.all([
    CoinTransaction.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CoinTransaction.countDocuments(filter),
  ]);

  const freshUser = await User.findById(req.user._id)
    .select("coinBalance heldCoins")
    .lean();

  const coinBalance = freshUser?.coinBalance ?? req.user.coinBalance;
  const heldCoins = freshUser?.heldCoins ?? req.user.heldCoins;

  return res.status(200).json({
    ok: true,
    wallet: {
      coinBalance,
      heldCoins,
      availableCoins: Math.max(0, coinBalance - heldCoins),
    },
    transactions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// POST /api/coins/checkout-session
export const createCheckoutSession = catchAsyncErrors(
  async (req, res, next) => {
    const stripe = getStripeClient();
    const selected = resolvePackageOrCoins(req.body || {});
    const currency = (process.env.STRIPE_CURRENCY || "usd").toLowerCase();
    const clientUrl = (
      process.env.CLIENT_URL || "http://localhost:5173"
    ).replace(/\/+$/, "");

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: req.user.email,
      client_reference_id: req.user._id.toString(),
      line_items: [
        {
          price_data: {
            currency,
            product_data: {
              name: `${selected.name} (${selected.coins} Coins)`,
              description: "Project Barter digital coin top-up",
            },
            unit_amount: selected.amountCents,
          },
          quantity: 1,
        },
      ],
      metadata: {
        userId: req.user._id.toString(),
        coins: String(selected.coins),
        packageId: selected.id,
      },
      success_url: `${clientUrl}/coins?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/coins?status=cancelled`,
    });

    return res.status(201).json({
      ok: true,
      sessionId: session.id,
      url: session.url,
      coins: selected.coins,
    });
  },
);

// POST /api/webhooks/stripe (mounted with express.raw({ type: "application/json" }))
export const handleStripeWebhook = catchAsyncErrors(async (req, res, next) => {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers["stripe-signature"];

  if (!webhookSecret || webhookSecret.startsWith("whsec_replace_with_")) {
    return next(
      new AppError(
        "Stripe webhook secret is not configured.",
        500,
        "STRIPE_WEBHOOK_CONFIG_MISSING",
      ),
    );
  }

  if (!signature) {
    return next(
      new AppError(
        "Missing stripe-signature header.",
        400,
        "MISSING_STRIPE_SIGNATURE",
      ),
    );
  }

  const stripe = getStripeClient();
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (err) {
    return next(
      new AppError(
        `Webhook signature verification failed: ${err.message}`,
        400,
        "INVALID_STRIPE_SIGNATURE",
      ),
    );
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object;

    // Only credit paid sessions
    if (session.payment_status && session.payment_status !== "paid") {
      return res.status(200).json({
        ok: true,
        received: true,
        ignored: `payment_status=${session.payment_status}`,
      });
    }

    const userId = session.metadata?.userId || session.client_reference_id;
    const coinsToCredit = Number(session.metadata?.coins);

    if (!userId || !Number.isInteger(coinsToCredit) || coinsToCredit <= 0) {
      return next(
        new AppError(
          "Stripe session metadata missing valid userId or coins.",
          400,
          "INVALID_STRIPE_METADATA",
        ),
      );
    }

    // Idempotency check by stripeSessionId or stripeEventId
    const existingTx = await CoinTransaction.findOne({
      $or: [
        { stripeSessionId: session.id },
        { "metadata.stripeEventId": event.id },
      ],
    }).lean();

    if (existingTx) {
      return res.status(200).json({
        ok: true,
        received: true,
        idempotent: true,
        message: "Webhook already processed.",
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $inc: { coinBalance: coinsToCredit } },
      { new: true },
    );

    if (!updatedUser) {
      return next(
        new AppError(
          `User not found for Stripe top-up: ${userId}`,
          404,
          "USER_NOT_FOUND",
        ),
      );
    }

    try {
      await CoinTransaction.create({
        userId: updatedUser._id,
        type: "TOP_UP",
        amount: coinsToCredit,
        balanceAfter: updatedUser.coinBalance,
        heldAfter: updatedUser.heldCoins,
        referenceId: session.payment_intent
          ? String(session.payment_intent)
          : session.id,
        stripeSessionId: session.id,
        description: `Stripe coin top-up (+${coinsToCredit} coins)`,
        metadata: {
          stripeEventId: event.id,
          stripeSessionId: session.id,
          packageId: session.metadata?.packageId || "custom",
          amountTotal: session.amount_total,
          currency: session.currency,
        },
      });
    } catch (err) {
      // Handle race condition if another concurrent webhook inserted the same stripeSessionId
      if (err.code === 11000) {
        return res.status(200).json({
          ok: true,
          received: true,
          idempotent: true,
          message: "Duplicate top-up transaction prevented.",
        });
      }
      throw err;
    }

    const io = req.app.get("io");
    if (io) {
      io.to(`user:${updatedUser._id.toString()}`).emit("coins:updated", {
        coinBalance: updatedUser.coinBalance,
        heldCoins: updatedUser.heldCoins,
        availableCoins: Math.max(
          0,
          updatedUser.coinBalance - updatedUser.heldCoins,
        ),
        addedCoins: coinsToCredit,
      });
    }
  }

  return res.status(200).json({ ok: true, received: true });
});
