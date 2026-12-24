import express from "express";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import requireVerifiedEmail from "../middlewares/requireVerifiedEmail.js";
import Item from "../models/Item.js";
import AuctionBid from "../models/AuctionBid.js";
import { placeBid } from "../controllers/auctionController.js";

const router = express.Router();

// GET /api/auctions
const getActiveAuctions = catchAsyncErrors(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

  const filter = {
    status: "active",
    listingType: { $in: ["auction", "both"] },
  };

  if (req.query.category) {
    filter.category = req.query.category;
  }

  const [auctions, total] = await Promise.all([
    Item.find(filter)
      .populate("userId", "name avatar")
      .populate("highestBidderId", "name avatar")
      .sort({ endTime: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Item.countDocuments(filter),
  ]);

  return res.status(200).json({
    ok: true,
    auctions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// GET /api/auctions/:itemId
const getAuctionById = catchAsyncErrors(async (req, res, next) => {
  const auction = await Item.findOne({
    _id: req.params.itemId,
    listingType: { $in: ["auction", "both"] },
  })
    .populate("userId", "name avatar location isEmailVerified")
    .populate("highestBidderId", "name avatar")
    .lean();

  if (!auction) {
    return next(new AppError("Auction not found.", 404, "AUCTION_NOT_FOUND"));
  }

  const bids = await AuctionBid.find({ itemId: auction._id })
    .populate("bidderId", "name avatar")
    .sort({ amount: -1, createdAt: -1 })
    .limit(25)
    .lean();

  return res.status(200).json({ ok: true, auction, bids });
});

// GET /api/auctions/:itemId/bids
const getAuctionBids = catchAsyncErrors(async (req, res) => {
  const bids = await AuctionBid.find({ itemId: req.params.itemId })
    .populate("bidderId", "name avatar")
    .sort({ amount: -1, createdAt: -1 })
    .limit(50)
    .lean();

  return res.status(200).json({ ok: true, bids });
});

router.get("/", getActiveAuctions);
router.get("/:itemId", getAuctionById);
router.get("/:itemId/bids", getAuctionBids);
router.post(
  "/:itemId/bids",
  isAuthenticatedUser,
  requireVerifiedEmail,
  placeBid,
);

export default router;
