import mongoose from "mongoose";

const itemImageSchema = new mongoose.Schema(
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

const itemSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Item owner (userId) is required"],
      index: true,
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      minlength: [3, "Title must be at least 3 characters"],
      maxlength: [120, "Title cannot exceed 120 characters"],
    },
    description: {
      type: String,
      required: [true, "Description is required"],
      trim: true,
      minlength: [10, "Description must be at least 10 characters"],
      maxlength: [2000, "Description cannot exceed 2000 characters"],
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      trim: true,
      maxlength: [60, "Category cannot exceed 60 characters"],
      index: true,
    },
    condition: {
      type: String,
      enum: {
        values: ["new", "like_new", "good", "fair", "for_parts"],
        message: "Invalid item condition",
      },
      required: [true, "Condition is required"],
    },
    listingType: {
      type: String,
      enum: {
        values: ["barter", "auction", "both"],
        message: "Listing type must be barter, auction, or both",
      },
      required: [true, "Listing type is required"],
      index: true,
    },
    images: {
      type: [itemImageSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= 5,
        message: "An item can have at most 5 images",
      },
      default: [],
    },
    // Barter & valuation fields
    estimatedCoinValue: {
      type: Number,
      min: [0, "Estimated coin value cannot be negative"],
      default: 0,
    },
    desiredTradeNotes: {
      type: String,
      trim: true,
      maxlength: [500, "Desired trade notes cannot exceed 500 characters"],
      default: "",
    },
    // Auction fields
    startingBid: {
      type: Number,
      min: [0, "Starting bid cannot be negative"],
      default: 0,
    },
    currentBid: {
      type: Number,
      min: [0, "Current bid cannot be negative"],
      default: 0,
    },
    highestBidderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    bidCount: {
      type: Number,
      min: [0, "Bid count cannot be negative"],
      default: 0,
    },
    auctionStartTime: {
      type: Date,
      default: null,
    },
    endTime: {
      type: Date,
      default: null,
      index: true,
    },
    // Lifecycle status
    status: {
      type: String,
      enum: {
        values: ["active", "locked", "completed", "cancelled", "ended"],
        message: "Invalid item status",
      },
      default: "active",
      index: true,
    },
    // Location & shipping/meetup options
    location: {
      city: { type: String, trim: true, default: "" },
      province: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "" },
    },
    shipping: {
      allowDelivery: { type: Boolean, default: true },
      allowMeetup: { type: Boolean, default: false },
      estimatedFeeCoins: {
        type: Number,
        min: [0, "Estimated shipping fee cannot be negative"],
        default: 0,
      },
      weightKg: {
        type: Number,
        min: [0, "Weight cannot be negative"],
        default: 0,
      },
      notes: {
        type: String,
        trim: true,
        maxlength: [300, "Shipping notes cannot exceed 300 characters"],
        default: "",
      },
    },
  },
  {
    timestamps: true,
  },
);

// Compound indexes for marketplace feeds and auction settlement queries
itemSchema.index({ status: 1, listingType: 1, createdAt: -1 });
itemSchema.index({ status: 1, endTime: 1 });
itemSchema.index({ title: "text", description: "text", category: "text" });

// Enforce auction endTime whenever listingType includes auctions
itemSchema.pre("validate", function () {
  const isAuctionListing =
    this.listingType === "auction" || this.listingType === "both";

  if (isAuctionListing && !this.endTime) {
    this.invalidate("endTime", "Auction listings require an endTime");
  }

  if (
    this.endTime &&
    this.auctionStartTime &&
    this.endTime <= this.auctionStartTime
  ) {
    this.invalidate(
      "endTime",
      "Auction endTime must be after auctionStartTime",
    );
  }
});

const Item = mongoose.model("Item", itemSchema);

export default Item;
