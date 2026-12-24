import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
      ],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 2,
        message: "A barter conversation must have exactly 2 participants",
      },
      required: [true, "Participants are required"],
    },
    itemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Item",
      default: null,
      index: true,
    },
    barterOfferId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BarterOffer",
      default: null,
      index: true,
    },
    // Deterministic key for 1-on-1 context rooms (e.g., sorted user IDs + optional offer/item)
    roomKey: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      index: true,
    },
    lastMessage: {
      text: { type: String, trim: true, default: "" },
      senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      sentAt: { type: Date, default: null },
    },
    unreadCounts: {
      type: Map,
      of: { type: Number, min: 0, default: 0 },
      default: () => new Map(),
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

conversationSchema.index({ participants: 1, updatedAt: -1 });
conversationSchema.index({ participants: 1, itemId: 1, barterOfferId: 1 });

conversationSchema.pre("validate", function () {
  if (!this.itemId && !this.barterOfferId) {
    this.invalidate(
      "itemId",
      "Conversation must be tied to an item or a barter offer",
    );
  }

  if (Array.isArray(this.participants) && this.participants.length === 2) {
    const [u1, u2] = this.participants.map((id) => id.toString());
    if (u1 === u2) {
      this.invalidate(
        "participants",
        "Cannot start a conversation with yourself",
      );
    }
  }
});

const Conversation = mongoose.model("Conversation", conversationSchema);

export default Conversation;
