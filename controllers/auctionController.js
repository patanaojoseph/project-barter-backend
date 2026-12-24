import mongoose from "mongoose";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import Item from "../models/Item.js";
import User from "../models/User.js";
import AuctionBid from "../models/AuctionBid.js";
import CoinTransaction from "../models/CoinTransaction.js";

// POST /api/auctions/:itemId/bids
export const placeBid = catchAsyncErrors(async (req, res, next) => {
  const amount = Number(req.body.amount);
  if (!Number.isInteger(amount) || amount < 1) {
    return next(
      new AppError(
        "Bid amount must be a positive integer.",
        400,
        "INVALID_BID_AMOUNT",
      ),
    );
  }

  const session = await mongoose.startSession();
  let bidDoc;
  let updatedItem;

  try {
    await session.withTransaction(async () => {
      const item = await Item.findById(req.params.itemId).session(session);
      if (!item || item.status !== "active") {
        throw new AppError("Auction is not active.", 409, "AUCTION_NOT_ACTIVE");
      }
      if (item.listingType !== "auction" && item.listingType !== "both") {
        throw new AppError(
          "This item does not accept auction bids.",
          400,
          "NOT_AUCTION_ITEM",
        );
      }
      if (!item.endTime || item.endTime <= new Date()) {
        throw new AppError("Auction has already ended.", 409, "AUCTION_ENDED");
      }
      if (item.userId.toString() === req.user._id.toString()) {
        throw new AppError(
          "You cannot bid on your own listing.",
          400,
          "SELF_BID_NOT_ALLOWED",
        );
      }

      const minRequiredBid =
        item.bidCount > 0 ? item.currentBid + 1 : Math.max(1, item.startingBid);
      if (amount < minRequiredBid) {
        throw new AppError(
          `Bid must be at least ${minRequiredBid} coins.`,
          400,
          "BID_TOO_LOW",
        );
      }

      // Release previous active bid's heldCoins
      const prevActiveBid = await AuctionBid.findOne({
        itemId: item._id,
        status: "active",
      }).session(session);

      if (prevActiveBid) {
        prevActiveBid.status = "outbid";
        await prevActiveBid.save({ session });

        const prevBidder = await User.findByIdAndUpdate(
          prevActiveBid.bidderId,
          { $inc: { heldCoins: -prevActiveBid.amount } },
          { new: true, session },
        );

        if (prevBidder) {
          const releaseTx = await CoinTransaction.create(
            [
              {
                userId: prevBidder._id,
                type: "BID_RELEASE",
                amount: prevActiveBid.amount,
                balanceAfter: prevBidder.coinBalance,
                heldAfter: prevBidder.heldCoins,
                referenceId: item._id.toString(),
                description: `Released outbid hold on ${item.title}`,
              },
            ],
            { session },
          );
          prevActiveBid.releaseTransactionId = releaseTx[0]._id;
          await prevActiveBid.save({ session });
        }
      }

      // Lock heldCoins for new bidder
      const bidder = await User.findById(req.user._id).session(session);
      const availableCoins =
        (bidder?.coinBalance || 0) - (bidder?.heldCoins || 0);
      if (!bidder || availableCoins < amount) {
        throw new AppError(
          "Insufficient available coins to place this bid.",
          409,
          "INSUFFICIENT_AVAILABLE_COINS",
        );
      }

      const updatedBidder = await User.findByIdAndUpdate(
        bidder._id,
        { $inc: { heldCoins: amount } },
        { new: true, session },
      );

      const [createdBid] = await AuctionBid.create(
        [
          {
            itemId: item._id,
            bidderId: bidder._id,
            amount,
            status: "active",
          },
        ],
        { session },
      );

      const [holdTx] = await CoinTransaction.create(
        [
          {
            userId: updatedBidder._id,
            type: "BID_HOLD",
            amount: -amount,
            balanceAfter: updatedBidder.coinBalance,
            heldAfter: updatedBidder.heldCoins,
            referenceId: item._id.toString(),
            description: `Held ${amount} coins for bid on ${item.title}`,
          },
        ],
        { session },
      );

      createdBid.coinTransactionId = holdTx._id;
      await createdBid.save({ session });

      updatedItem = await Item.findByIdAndUpdate(
        item._id,
        {
          $set: { currentBid: amount, highestBidderId: bidder._id },
          $inc: { bidCount: 1 },
        },
        { new: true, session },
      );

      bidDoc = createdBid;
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`auction:${updatedItem._id.toString()}`).emit("auction:bidPlaced", {
        itemId: updatedItem._id,
        currentBid: updatedItem.currentBid,
        highestBidderId: updatedItem.highestBidderId,
        bidCount: updatedItem.bidCount,
        bid: bidDoc,
      });
    }

    return res.status(201).json({ ok: true, bid: bidDoc, item: updatedItem });
  } finally {
    await session.endSession();
  }
});
