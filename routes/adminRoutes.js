import express from "express";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { isAuthenticatedUser, authorizeRoles } from "../middlewares/auth.js";
import User from "../models/User.js";
import CoinTransaction from "../models/CoinTransaction.js";
import {
  toggleUserSuspension,
  moderateItem,
  getPlatformMetrics,
} from "../controllers/adminController.js";

const router = express.Router();

// All admin routes require authentication + admin role
router.use(isAuthenticatedUser, authorizeRoles("admin"));

// GET /api/admin/users
const getAdminUsers = catchAsyncErrors(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const [users, total] = await Promise.all([
    User.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(),
  ]);

  return res.status(200).json({
    ok: true,
    users,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// GET /api/admin/transactions
const getAdminTransactions = catchAsyncErrors(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const filter = {};

  if (req.query.type) {
    filter.type = req.query.type;
  }

  const [transactions, total] = await Promise.all([
    CoinTransaction.find(filter)
      .populate("userId", "name email")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CoinTransaction.countDocuments(filter),
  ]);

  return res.status(200).json({
    ok: true,
    transactions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

router.get("/metrics", getPlatformMetrics);
router.get("/users", getAdminUsers);
router.get("/transactions", getAdminTransactions);
router.patch("/users/:userId/suspension", toggleUserSuspension);
router.patch("/items/:itemId/moderate", moderateItem);

export default router;
