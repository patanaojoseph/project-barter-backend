import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Item from "../models/Item.js";
import BarterOffer from "../models/BarterOffer.js";

const buildRoomKey = ({ userA, userB, itemId, barterOfferId }) => {
  const sortedUsers = [userA.toString(), userB.toString()].sort().join("_");
  const contextPart = barterOfferId
    ? `offer:${barterOfferId.toString()}`
    : `item:${itemId.toString()}`;
  return `${sortedUsers}__${contextPart}`;
};

// GET /api/chat/conversations
export const getMyConversations = catchAsyncErrors(async (req, res) => {
  const conversations = await Conversation.find({
    participants: req.user._id,
    isArchived: false,
  })
    .populate("participants", "name avatar isEmailVerified")
    .populate("itemId", "title images status")
    .populate("barterOfferId", "status offeredCoins requestedCoins")
    .sort({ updatedAt: -1 })
    .lean();

  const formatted = conversations.map((conv) => {
    const rawUnread =
      conv.unreadCounts instanceof Map
        ? conv.unreadCounts.get(req.user._id.toString())
        : conv.unreadCounts?.[req.user._id.toString()];

    return {
      ...conv,
      unreadCount: Number(rawUnread) || 0,
    };
  });

  return res.status(200).json({ ok: true, conversations: formatted });
});

// POST /api/chat/conversations
export const getOrCreateConversation = catchAsyncErrors(
  async (req, res, next) => {
    const { recipientId, itemId = null, barterOfferId = null } = req.body;

    if (!itemId && !barterOfferId) {
      return next(
        new AppError(
          "Either itemId or barterOfferId is required to start a conversation.",
          400,
          "MISSING_CHAT_CONTEXT",
        ),
      );
    }

    let resolvedItemId = itemId;
    let resolvedOfferId = barterOfferId;
    let otherParticipantId = recipientId;

    if (barterOfferId) {
      const offer = await BarterOffer.findById(barterOfferId).lean();
      if (!offer) {
        return next(
          new AppError("Barter offer not found.", 404, "OFFER_NOT_FOUND"),
        );
      }
      const isParty =
        offer.fromUserId.toString() === req.user._id.toString() ||
        offer.toUserId.toString() === req.user._id.toString();
      if (!isParty) {
        return next(
          new AppError(
            "Not a participant in this barter offer.",
            403,
            "FORBIDDEN",
          ),
        );
      }
      resolvedOfferId = offer._id;
      resolvedItemId = offer.itemId;
      otherParticipantId =
        offer.fromUserId.toString() === req.user._id.toString()
          ? offer.toUserId
          : offer.fromUserId;
    } else if (itemId) {
      const item = await Item.findById(itemId).lean();
      if (!item) {
        return next(new AppError("Item not found.", 404, "ITEM_NOT_FOUND"));
      }
      resolvedItemId = item._id;
      if (!otherParticipantId) {
        otherParticipantId = item.userId;
      }
    }

    if (!otherParticipantId) {
      return next(
        new AppError(
          "recipientId is required to start a conversation.",
          400,
          "RECIPIENT_REQUIRED",
        ),
      );
    }

    if (otherParticipantId.toString() === req.user._id.toString()) {
      return next(
        new AppError(
          "Cannot start a conversation with yourself.",
          400,
          "SELF_CHAT_NOT_ALLOWED",
        ),
      );
    }

    const roomKey = buildRoomKey({
      userA: req.user._id,
      userB: otherParticipantId,
      itemId: resolvedItemId,
      barterOfferId: resolvedOfferId,
    });

    let conversation = await Conversation.findOne({ roomKey });
    if (!conversation) {
      conversation = await Conversation.create({
        participants: [req.user._id, otherParticipantId],
        itemId: resolvedItemId,
        barterOfferId: resolvedOfferId,
        roomKey,
        unreadCounts: {
          [req.user._id.toString()]: 0,
          [otherParticipantId.toString()]: 0,
        },
      });
    }

    return res.status(201).json({ ok: true, conversation });
  },
);

// GET /api/chat/conversations/:conversationId/messages
export const getConversationMessages = catchAsyncErrors(
  async (req, res, next) => {
    const conversation = await Conversation.findById(
      req.params.conversationId,
    ).lean();
    if (!conversation) {
      return next(
        new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND"),
      );
    }

    const isParticipant = conversation.participants.some(
      (id) => id.toString() === req.user._id.toString(),
    );
    if (!isParticipant) {
      return next(
        new AppError(
          "Not authorized to view this conversation.",
          403,
          "FORBIDDEN",
        ),
      );
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));

    const [messages, total] = await Promise.all([
      Message.find({ conversationId: conversation._id })
        .populate("senderId", "name avatar")
        .sort({ createdAt: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Message.countDocuments({ conversationId: conversation._id }),
    ]);

    return res.status(200).json({
      ok: true,
      messages,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  },
);

// POST /api/chat/conversations/:conversationId/messages
export const sendConversationMessage = catchAsyncErrors(
  async (req, res, next) => {
    const conversation = await Conversation.findById(req.params.conversationId);
    if (!conversation) {
      return next(
        new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND"),
      );
    }

    const isParticipant = conversation.participants.some(
      (id) => id.toString() === req.user._id.toString(),
    );
    if (!isParticipant) {
      return next(
        new AppError(
          "Not authorized to post in this conversation.",
          403,
          "FORBIDDEN",
        ),
      );
    }

    const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
    const attachments = Array.isArray(req.body.attachments)
      ? req.body.attachments
      : [];
    const messageType = req.body.messageType || "text";

    if (!body && attachments.length === 0) {
      return next(
        new AppError(
          "Message must contain text or at least one attachment.",
          400,
          "EMPTY_MESSAGE",
        ),
      );
    }

    const message = await Message.create({
      conversationId: conversation._id,
      senderId: req.user._id,
      itemId: conversation.itemId,
      barterOfferId: conversation.barterOfferId,
      messageType,
      body,
      attachments,
      readBy: [{ userId: req.user._id, readAt: new Date() }],
    });

    const otherParticipant = conversation.participants.find(
      (id) => id.toString() !== req.user._id.toString(),
    );

    const previewText = body || (attachments.length > 0 ? "[Attachment]" : "");
    conversation.lastMessage = {
      text: previewText,
      senderId: req.user._id,
      sentAt: message.createdAt,
    };

    if (otherParticipant) {
      const otherKey = otherParticipant.toString();
      const currentUnread =
        Number(conversation.unreadCounts?.get(otherKey)) || 0;
      conversation.unreadCounts.set(otherKey, currentUnread + 1);
    }

    await conversation.save();
    await message.populate("senderId", "name avatar");

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversation._id.toString()}`).emit("message:new", {
        conversationId: conversation._id,
        message,
      });
      if (otherParticipant) {
        io.to(`user:${otherParticipant.toString()}`).emit(
          "conversation:updated",
          {
            conversationId: conversation._id,
            lastMessage: conversation.lastMessage,
          },
        );
      }
    }

    return res.status(201).json({ ok: true, message });
  },
);

// PATCH /api/chat/conversations/:conversationId/read
export const markConversationRead = catchAsyncErrors(async (req, res, next) => {
  const conversation = await Conversation.findById(req.params.conversationId);
  if (!conversation) {
    return next(
      new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND"),
    );
  }

  const isParticipant = conversation.participants.some(
    (id) => id.toString() === req.user._id.toString(),
  );
  if (!isParticipant) {
    return next(
      new AppError(
        "Not authorized to access this conversation.",
        403,
        "FORBIDDEN",
      ),
    );
  }

  conversation.unreadCounts.set(req.user._id.toString(), 0);
  await conversation.save();

  await Message.updateMany(
    {
      conversationId: conversation._id,
      senderId: { $ne: req.user._id },
      "readBy.userId": { $ne: req.user._id },
    },
    { $push: { readBy: { userId: req.user._id, readAt: new Date() } } },
  );

  return res
    .status(200)
    .json({ ok: true, message: "Conversation marked as read." });
});
