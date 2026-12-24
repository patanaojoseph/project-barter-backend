import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: [true, "Conversation ID is required"],
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Sender ID is required"],
      index: true,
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
    messageType: {
      type: String,
      enum: {
        values: ["text", "image", "offer_update", "system"],
        message: "Invalid message type",
      },
      default: "text",
    },
    body: {
      type: String,
      trim: true,
      maxlength: [2000, "Message body cannot exceed 2000 characters"],
      default: "",
    },
    attachments: {
      type: [
        {
          url: { type: String, required: true, trim: true },
          publicId: { type: String, default: "", trim: true },
        },
      ],
      default: [],
    },
    readBy: {
      type: [
        {
          userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },
          readAt: {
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

messageSchema.index({ conversationId: 1, createdAt: 1 });

messageSchema.pre("validate", function () {
  const hasBody = typeof this.body === "string" && this.body.trim().length > 0;
  const hasAttachments =
    Array.isArray(this.attachments) && this.attachments.length > 0;

  if (!hasBody && !hasAttachments) {
    this.invalidate(
      "body",
      "Message must contain text or at least one attachment",
    );
  }
});

const Message = mongoose.model("Message", messageSchema);

export default Message;
