import mongoose from "mongoose";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import BarterOffer from "../models/BarterOffer.js";
import Item from "../models/Item.js";
import User from "../models/User.js";
import CoinTransaction from "../models/CoinTransaction.js";
import Delivery from "../models/Delivery.js";

// POST /api/barters/offers/:offerId/accept
export const acceptBarterOffer = catchAsyncErrors(async (req, res, next) => {
  const session = await mongoose.startSession();
  let resultOffer;

  try {
    await session.withTransaction(async () => {
      const offer = await BarterOffer.findById(req.params.offerId).session(
        session,
      );
      if (!offer) {
        throw new AppError("Barter offer not found.", 404, "OFFER_NOT_FOUND");
      }
      if (offer.toUserId.toString() !== req.user._id.toString()) {
        throw new AppError(
          "Only the target item owner can accept this offer.",
          403,
          "FORBIDDEN",
        );
      }
      if (offer.status !== "pending" || offer.expiresAt <= new Date()) {
        throw new AppError(
          "Offer is no longer pending or has expired.",
          409,
          "OFFER_NOT_PENDING",
        );
      }

      const targetItem = await Item.findOneAndUpdate(
        { _id: offer.itemId, status: "active" },
        { $set: { status: "locked" } },
        { new: true, session },
      );
      if (!targetItem) {
        throw new AppError(
          "Target item is no longer active.",
          409,
          "TARGET_ITEM_UNAVAILABLE",
        );
      }

      if (offer.offeredItemIds?.length) {
        const lockedOffered = await Item.updateMany(
          {
            _id: { $in: offer.offeredItemIds },
            userId: offer.fromUserId,
            status: "active",
          },
          { $set: { status: "locked" } },
          { session },
        );
        if (lockedOffered.modifiedCount !== offer.offeredItemIds.length) {
          throw new AppError(
            "One or more offered items are no longer active.",
            409,
            "OFFERED_ITEM_UNAVAILABLE",
          );
        }
      }

      const offeredCoins = Number(offer.offeredCoins) || 0;
      const requestedCoins = Number(offer.requestedCoins) || 0;
      const ledgerEntries = [];

      // 1. Proposer (fromUserId) -> Target owner (toUserId)
      if (offeredCoins > 0) {
        const proposer = await User.findById(offer.fromUserId).session(session);
        const proposerHeld = proposer?.heldCoins || 0;
        const proposerBalance = proposer?.coinBalance || 0;
        const proposerAvailable = proposerBalance - proposerHeld;

        if (!proposer || proposerAvailable < offeredCoins) {
          throw new AppError(
            "Proposer has insufficient available coins for offeredCoins.",
            409,
            "INSUFFICIENT_PROPOSER_COINS",
          );
        }

        const updatedProposer = await User.findByIdAndUpdate(
          offer.fromUserId,
          { $inc: { coinBalance: -offeredCoins } },
          { new: true, session },
        );
        const updatedOwner = await User.findByIdAndUpdate(
          offer.toUserId,
          { $inc: { coinBalance: offeredCoins } },
          { new: true, session },
        );

        ledgerEntries.push(
          {
            userId: updatedProposer._id,
            type: "TRADE_FEE",
            amount: -offeredCoins,
            balanceAfter: updatedProposer.coinBalance,
            heldAfter: updatedProposer.heldCoins ?? 0,
            referenceId: offer._id.toString(),
            description: `Offered ${offeredCoins} coins in barter offer ${offer._id}`,
          },
          {
            userId: updatedOwner._id,
            type: "REWARD",
            amount: offeredCoins,
            balanceAfter: updatedOwner.coinBalance,
            heldAfter: updatedOwner.heldCoins ?? 0,
            referenceId: offer._id.toString(),
            description: `Received ${offeredCoins} offered coins from barter offer ${offer._id}`,
          },
        );
      }

      // 2. Target owner (toUserId) -> Proposer (fromUserId)
      if (requestedCoins > 0) {
        const owner = await User.findById(offer.toUserId).session(session);
        const ownerHeld = owner?.heldCoins || 0;
        const ownerBalance = owner?.coinBalance || 0;
        const ownerAvailable = ownerBalance - ownerHeld;

        if (!owner || ownerAvailable < requestedCoins) {
          throw new AppError(
            "Target item owner has insufficient available coins for requestedCoins.",
            409,
            "INSUFFICIENT_OWNER_COINS",
          );
        }

        const updatedOwner = await User.findByIdAndUpdate(
          offer.toUserId,
          { $inc: { coinBalance: -requestedCoins } },
          { new: true, session },
        );
        const updatedProposer = await User.findByIdAndUpdate(
          offer.fromUserId,
          { $inc: { coinBalance: requestedCoins } },
          { new: true, session },
        );

        ledgerEntries.push(
          {
            userId: updatedOwner._id,
            type: "TRADE_FEE",
            amount: -requestedCoins,
            balanceAfter: updatedOwner.coinBalance,
            heldAfter: updatedOwner.heldCoins ?? 0,
            referenceId: offer._id.toString(),
            description: `Paid ${requestedCoins} requested coins in barter offer ${offer._id}`,
          },
          {
            userId: updatedProposer._id,
            type: "REWARD",
            amount: requestedCoins,
            balanceAfter: updatedProposer.coinBalance,
            heldAfter: updatedProposer.heldCoins ?? 0,
            referenceId: offer._id.toString(),
            description: `Received ${requestedCoins} requested coins from barter offer ${offer._id}`,
          },
        );
      }

      if (ledgerEntries.length > 0) {
        await CoinTransaction.create(ledgerEntries, { session, ordered: true });
      }

      offer.status = "accepted";
      offer.respondedAt = new Date();
      await offer.save({ session });

      await BarterOffer.updateMany(
        {
          itemId: offer.itemId,
          _id: { $ne: offer._id },
          status: "pending",
        },
        { $set: { status: "rejected", respondedAt: new Date() } },
        { session },
      );

      await Delivery.create(
        [
          {
            sourceType: "barter",
            barterOfferId: offer._id,
            itemId: offer.itemId,
            senderId: offer.toUserId,
            recipientId: offer.fromUserId,
            fulfillmentMethod:
              targetItem.shipping?.allowDelivery !== false
                ? "courier"
                : "meetup",
          },
        ],
        { session },
      );

      resultOffer = offer;
    });

    const io = req.app.get("io");
    if (io && resultOffer) {
      for (const uid of [
        resultOffer.fromUserId.toString(),
        resultOffer.toUserId.toString(),
      ]) {
        const u = await User.findById(uid)
          .select("coinBalance heldCoins")
          .lean();
        if (u) {
          const held = u.heldCoins ?? 0;
          io.to(`user:${uid}`).emit("coins:updated", {
            coinBalance: u.coinBalance,
            heldCoins: held,
            availableCoins: Math.max(0, u.coinBalance - held),
          });
        }
      }
      io.to(`user:${resultOffer.fromUserId.toString()}`).emit("offer:updated", {
        offer: resultOffer,
      });
    }

    return res.status(200).json({ ok: true, offer: resultOffer });
  } finally {
    await session.endSession();
  }
});
