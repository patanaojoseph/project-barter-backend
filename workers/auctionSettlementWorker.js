import mongoose from "mongoose";
import Item from "../models/Item.js";
import AuctionBid from "../models/AuctionBid.js";
import User from "../models/User.js";
import CoinTransaction from "../models/CoinTransaction.js";
import Delivery from "../models/Delivery.js";

export const settleExpiredAuctions = async (io = null) => {
  const expiredItems = await Item.find({
    status: "active",
    listingType: { $in: ["auction", "both"] },
    endTime: { $lte: new Date() },
  }).lean();

  for (const rawItem of expiredItems) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const item = await Item.findOneAndUpdate(
          { _id: rawItem._id, status: "active" },
          { $set: { status: "ended" } },
          { new: true, session },
        );
        if (!item) return;

        const winningBid = await AuctionBid.findOne({
          itemId: item._id,
          status: "active",
        }).session(session);

        if (!winningBid) return;

        const winner = await User.findByIdAndUpdate(
          winningBid.bidderId,
          {
            $inc: {
              coinBalance: -winningBid.amount,
              heldCoins: -winningBid.amount,
            },
          },
          { new: true, session },
        );

        const seller = await User.findByIdAndUpdate(
          item.userId,
          { $inc: { coinBalance: winningBid.amount } },
          { new: true, session },
        );

        winningBid.status = "won";
        await winningBid.save({ session });

        if (winner) {
          await CoinTransaction.create(
            [
              {
                userId: winner._id,
                type: "TRADE_FEE",
                amount: -winningBid.amount,
                balanceAfter: winner.coinBalance,
                heldAfter: winner.heldCoins,
                referenceId: item._id.toString(),
                description: `Won auction for ${item.title} (${winningBid.amount} coins)`,
              },
            ],
            { session },
          );
        }

        if (seller) {
          await CoinTransaction.create(
            [
              {
                userId: seller._id,
                type: "REWARD",
                amount: winningBid.amount,
                balanceAfter: seller.coinBalance,
                heldAfter: seller.heldCoins,
                referenceId: item._id.toString(),
                description: `Auction payout for ${item.title} (${winningBid.amount} coins)`,
              },
            ],
            { session },
          );
        }

        await Delivery.create(
          [
            {
              sourceType: "auction",
              auctionBidId: winningBid._id,
              itemId: item._id,
              senderId: item.userId,
              recipientId: winningBid.bidderId,
              fulfillmentMethod:
                item.shipping?.allowDelivery !== false ? "courier" : "meetup",
            },
          ],
          { session },
        );

        if (io) {
          io.to(`auction:${item._id.toString()}`).emit("auction:ended", {
            itemId: item._id,
            winnerId: winningBid.bidderId,
            winningAmount: winningBid.amount,
          });
        }
      });
    } catch (err) {
      console.error(
        `[Auction Settlement] Failed for item ${rawItem._id}:`,
        err.message,
      );
    } finally {
      await session.endSession();
    }
  }
};

export const startAuctionSettlementWorker = (io, intervalMs = 30000) => {
  return setInterval(() => {
    settleExpiredAuctions(io).catch((err) =>
      console.error("[Auction Settlement Interval Error]:", err),
    );
  }, intervalMs);
};
