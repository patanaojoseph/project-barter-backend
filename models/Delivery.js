import mongoose from "mongoose";

const deliveryEventLogSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      trim: true,
      default: "",
    },
    source: {
      type: String,
      enum: {
        values: ["webhook", "system", "user", "admin"],
        message: "Invalid delivery event source",
      },
      default: "system",
    },
    status: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      trim: true,
      maxlength: [400, "Event message cannot exceed 400 characters"],
      default: "",
    },
    locationText: {
      type: String,
      trim: true,
      maxlength: [200, "Location text cannot exceed 200 characters"],
      default: "",
    },
    rawPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    occurredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const addressSnapshotSchema = new mongoose.Schema(
  {
    fullName: { type: String, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    street: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    province: { type: String, trim: true, default: "" },
    postalCode: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const deliverySchema = new mongoose.Schema(
  {
    // Source transaction: either a completed BarterOffer or a won AuctionBid / auction Item
    sourceType: {
      type: String,
      enum: {
        values: ["barter", "auction"],
        message: "Delivery sourceType must be barter or auction",
      },
      required: [true, "Delivery sourceType is required"],
      index: true,
    },
    barterOfferId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BarterOffer",
      default: null,
      index: true,
    },
    auctionBidId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AuctionBid",
      default: null,
      index: true,
    },
    itemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Item",
      required: [true, "Primary item ID (itemId) is required"],
      index: true,
    },
    // Sender / seller / barter owner and recipient / winner
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Sender user ID (senderId) is required"],
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Recipient user ID (recipientId) is required"],
      index: true,
    },
    fulfillmentMethod: {
      type: String,
      enum: {
        values: ["courier", "meetup"],
        message: "Fulfillment method must be courier or meetup",
      },
      required: [true, "Fulfillment method is required"],
      index: true,
    },
    courier: {
      provider: { type: String, trim: true, default: "" },
      serviceLevel: { type: String, trim: true, default: "" },
      trackingNumber: { type: String, trim: true, default: "" },
      trackingUrl: { type: String, trim: true, default: "" },
      feeCoins: {
        type: Number,
        min: [0, "Courier fee coins cannot be negative"],
        default: 0,
      },
    },
    meetup: {
      locationName: { type: String, trim: true, default: "" },
      addressText: { type: String, trim: true, default: "" },
      scheduledAt: { type: Date, default: null },
      notes: {
        type: String,
        trim: true,
        maxlength: [400, "Meetup notes cannot exceed 400 characters"],
        default: "",
      },
    },
    pickupAddress: {
      type: addressSnapshotSchema,
      default: () => ({}),
    },
    dropoffAddress: {
      type: addressSnapshotSchema,
      default: () => ({}),
    },
    status: {
      type: String,
      enum: {
        values: [
          "pending_dispatch",
          "scheduled",
          "in_transit",
          "out_for_delivery",
          "delivered",
          "failed",
          "cancelled",
          "disputed",
        ],
        message: "Invalid delivery status",
      },
      default: "pending_dispatch",
      index: true,
    },
    webhookEventLogs: {
      type: [deliveryEventLogSchema],
      default: [],
    },
    dispatchedAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

deliverySchema.index({ senderId: 1, status: 1, createdAt: -1 });
deliverySchema.index({ recipientId: 1, status: 1, createdAt: -1 });
deliverySchema.index({ "courier.trackingNumber": 1 }, { sparse: true });

deliverySchema.pre("validate", function () {
  if (this.sourceType === "barter" && !this.barterOfferId) {
    this.invalidate(
      "barterOfferId",
      "barterOfferId is required when sourceType is barter",
    );
  }

  if (this.sourceType === "auction" && !this.auctionBidId) {
    this.invalidate(
      "auctionBidId",
      "auctionBidId is required when sourceType is auction",
    );
  }

  if (
    this.senderId &&
    this.recipientId &&
    this.senderId.toString() === this.recipientId.toString()
  ) {
    this.invalidate(
      "recipientId",
      "Sender and recipient cannot be the same user",
    );
  }
});

deliverySchema.pre("save", function () {
  const now = new Date();

  if (
    this.isNew &&
    (!this.webhookEventLogs || this.webhookEventLogs.length === 0)
  ) {
    this.webhookEventLogs.push({
      source: "system",
      status: this.status,
      message: `Delivery record created (${this.fulfillmentMethod})`,
      occurredAt: now,
    });
  } else if (this.isModified("status")) {
    if (
      (this.status === "in_transit" || this.status === "out_for_delivery") &&
      !this.dispatchedAt
    ) {
      this.dispatchedAt = now;
    }

    if (this.status === "delivered" && !this.deliveredAt) {
      this.deliveredAt = now;
    }

    if (this.status === "cancelled" && !this.cancelledAt) {
      this.cancelledAt = now;
    }
  }
});

const Delivery = mongoose.model("Delivery", deliverySchema);

export default Delivery;
