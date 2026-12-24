import mongoose from "mongoose";

const auctionBidSchema = new mongoose.Schema(
  {
    itemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Item",
      required: [true, "Auction item ID (itemId) is required"],
      index: true,
    },
    bidderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Bidder user ID (bidderId) is required"],
      index: true,
    },
    amount: {
      type: Number,
      required: [true, "Bid amount is required"],
      min: [1, "Bid amount must be at least 1 coin"],
      validate: {
        validator: (v) => Number.isFinite(v) && Number.isInteger(v),
        message: "Bid amount must be a whole integer number of coins",
      },
    },
    status: {
      type: String,
      enum: {
        values: ["active", "outbid", "won", "refunded"],
        message: "Invalid auction bid status",
      },
      default: "active",
      index: true,
    },
    placedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    outbidAt: {
      type: Date,
      default: null,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    coinTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CoinTransaction",
      default: null,
    },
    releaseTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CoinTransaction",
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [240, "Notes cannot exceed 240 characters"],
      default: "",
    },
  },
  {
    timestamps: true,
  },
);

// Indexes for live auction leaderboards, bidder history, and release/settlement lookups
auctionBidSchema.index({ itemId: 1, amount: -1, createdAt: -1 });
auctionBidSchema.index({ itemId: 1, status: 1 });
auctionBidSchema.index({ bidderId: 1, status: 1, createdAt: -1 });

// Keep status transition timestamps consistent
auctionBidSchema.pre("save", function () {
  const now = new Date();

  if (this.isNew && !this.placedAt) {
    this.placedAt = now;
  }

  if (this.isModified("status")) {
    if (this.status === "outbid" && !this.outbidAt) {
      this.outbidAt = now;
    }

    if (
      (this.status === "won" || this.status === "refunded") &&
      !this.settledAt
    ) {
      this.settledAt = now;
    }
  }
});

const AuctionBid = mongoose.model("AuctionBid", auctionBidSchema);

export default AuctionBid;
