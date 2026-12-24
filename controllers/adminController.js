import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import User from "../models/User.js";
import Item from "../models/Item.js";
import CoinTransaction from "../models/CoinTransaction.js";
import Delivery from "../models/Delivery.js";

// PATCH /api/admin/users/:userId/suspension
export const toggleUserSuspension = catchAsyncErrors(async (req, res, next) => {
  const { isSuspended } = req.body;
  if (typeof isSuspended !== "boolean") {
    return next(
      new AppError(
        "isSuspended must be a boolean.",
        400,
        "INVALID_SUSPENSION_FLAG",
      ),
    );
  }

  const user = await User.findByIdAndUpdate(
    req.params.userId,
    { $set: { isSuspended } },
    { new: true },
  ).select("-password");

  if (!user) {
    return next(new AppError("User not found.", 404, "USER_NOT_FOUND"));
  }

  return res.status(200).json({ ok: true, user });
});

// PATCH /api/admin/items/:itemId/moderate
export const moderateItem = catchAsyncErrors(async (req, res, next) => {
  const { status } = req.body;
  const allowed = ["active", "locked", "completed", "cancelled", "ended"];
  if (!allowed.includes(status)) {
    return next(new AppError("Invalid status.", 400, "INVALID_ITEM_STATUS"));
  }

  const item = await Item.findByIdAndUpdate(
    req.params.itemId,
    { $set: { status } },
    { new: true },
  );
  if (!item) {
    return next(new AppError("Item not found.", 404, "ITEM_NOT_FOUND"));
  }

  return res.status(200).json({ ok: true, item });
});

// GET /api/admin/metrics
export const getPlatformMetrics = catchAsyncErrors(async (req, res) => {
  const [userCount, suspendedCount, itemStats, coinStats, deliveryStats] =
    await Promise.all([
      User.countDocuments(),
      User.countDocuments({ isSuspended: true }),
      Item.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      CoinTransaction.aggregate([
        {
          $group: {
            _id: "$type",
            totalAmount: { $sum: "$amount" },
            txCount: { $sum: 1 },
          },
        },
      ]),
      Delivery.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    ]);

  return res.status(200).json({
    ok: true,
    metrics: {
      users: { total: userCount, suspended: suspendedCount },
      itemsByStatus: itemStats,
      coinTransactionsByType: coinStats,
      deliveriesByStatus: deliveryStats,
    },
  });
});
