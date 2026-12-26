import mongoose from "mongoose";

const offerImageSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, "Image URL is required"],
      trim: true,
    },
    publicId: {
      type: String,
      required: [true, "Image public ID is required"],
      trim: true,
    },
  },
  { _id: false },
);

const barterOfferSchema = new mongoose.Schema(
  {
    fromUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Proposer user ID (fromUserId) is required"],
      index: true,
    },
    toUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Target item owner ID (toUserId) is required"],
      index: true,
    },
    itemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Item",
      required: [true, "Target item ID (itemId) is required"],
      index: true,
    },
    offeredItemIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Item",
        },
      ],
      validate: {
        validator: function (arr) {
          const hasItems = Array.isArray(arr) && arr.length > 0;
          const hasOfferImages =
            Array.isArray(this.offeredImages) && this.offeredImages.length > 0;
          const hasCoins =
            (typeof this.offeredCoins === "number" && this.offeredCoins > 0) ||
            (typeof this.requestedCoins === "number" &&
              this.requestedCoins > 0);
          return hasItems || hasOfferImages || hasCoins;
        },
        message:
          "Offer must include at least one offered item, photo, or a positive coin amount",
      },
      default: [],
    },
    offeredImages: {
      type: [offerImageSchema],
      default: [],
    },
    offeredCoins: {
      type: Number,
      min: [0, "Offered coins cannot be negative"],
      default: 0,
    },
    requestedCoins: {
      type: Number,
      min: [0, "Requested coins cannot be negative"],
      default: 0,
    },
    message: {
      type: String,
      trim: true,
      maxlength: [600, "Offer message cannot exceed 600 characters"],
      default: "",
    },
    status: {
      type: String,
      enum: {
        values: ["pending", "accepted", "rejected", "cancelled", "completed"],
        message: "Invalid barter offer status",
      },
      default: "pending",
      index: true,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days default
      index: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    statusHistory: {
      type: [
        {
          status: {
            type: String,
            enum: ["pending", "accepted", "rejected", "cancelled", "completed"],
            required: true,
          },
          changedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
          },
          note: {
            type: String,
            trim: true,
            maxlength: [240, "Audit note cannot exceed 240 characters"],
            default: "",
          },
          changedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

// Compound indexes for inbox/outbox feeds and target listing offer lookups
barterOfferSchema.index({ toUserId: 1, status: 1, createdAt: -1 });
barterOfferSchema.index({ fromUserId: 1, status: 1, createdAt: -1 });
barterOfferSchema.index({ itemId: 1, status: 1 });

// Prevent proposing a trade to yourself and stamp audit/lifecycle timestamps
barterOfferSchema.pre("validate", function () {
  if (
    this.fromUserId &&
    this.toUserId &&
    this.fromUserId.toString() === this.toUserId.toString()
  ) {
    this.invalidate("toUserId", "You cannot send a barter offer to yourself");
  }
});

barterOfferSchema.pre("save", function () {
  if (this.isNew && (!this.statusHistory || this.statusHistory.length === 0)) {
    this.statusHistory.push({
      status: this.status,
      changedBy: this.fromUserId,
      note: "Offer created",
      changedAt: new Date(),
    });
  } else if (this.isModified("status")) {
    const now = new Date();
    if (
      (this.status === "accepted" || this.status === "rejected") &&
      !this.respondedAt
    ) {
      this.respondedAt = now;
    }
    if (this.status === "completed" && !this.completedAt) {
      this.completedAt = now;
    }
    if (this.status === "cancelled" && !this.cancelledAt) {
      this.cancelledAt = now;
    }

    this.statusHistory.push({
      status: this.status,
      changedAt: now,
    });
  }
});

const BarterOffer = mongoose.model("BarterOffer", barterOfferSchema);

export default BarterOffer;
