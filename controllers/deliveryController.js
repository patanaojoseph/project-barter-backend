import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import Delivery from "../models/Delivery.js";

const ALLOWED_STATUSES = [
  "pending_dispatch",
  "scheduled",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "failed",
  "cancelled",
  "disputed",
];

// GET /api/deliveries/me
export const getMyDeliveries = catchAsyncErrors(async (req, res) => {
  const roleFilter = req.query.role;
  const filter =
    roleFilter === "sender"
      ? { senderId: req.user._id }
      : roleFilter === "recipient"
        ? { recipientId: req.user._id }
        : {
            $or: [{ senderId: req.user._id }, { recipientId: req.user._id }],
          };

  if (req.query.status && ALLOWED_STATUSES.includes(req.query.status)) {
    filter.status = req.query.status;
  }

  const deliveries = await Delivery.find(filter)
    .populate("itemId", "title images listingType")
    .populate("senderId", "name avatar")
    .populate("recipientId", "name avatar")
    .sort({ createdAt: -1 })
    .lean();

  return res.status(200).json({ ok: true, deliveries });
});

// GET /api/deliveries/:id
export const getDeliveryById = catchAsyncErrors(async (req, res, next) => {
  const delivery = await Delivery.findById(req.params.id)
    .populate("itemId", "title images listingType")
    .populate("senderId", "name avatar")
    .populate("recipientId", "name avatar")
    .lean();

  if (!delivery) {
    return next(
      new AppError("Delivery record not found.", 404, "DELIVERY_NOT_FOUND"),
    );
  }

  const isParty =
    delivery.senderId?._id?.toString() === req.user._id.toString() ||
    delivery.recipientId?._id?.toString() === req.user._id.toString() ||
    req.user.role === "admin";

  if (!isParty) {
    return next(
      new AppError("Not authorized to view this delivery.", 403, "FORBIDDEN"),
    );
  }

  return res.status(200).json({ ok: true, delivery });
});

// PATCH /api/deliveries/:id/status
export const updateDeliveryStatus = catchAsyncErrors(async (req, res, next) => {
  const delivery = await Delivery.findById(req.params.id);
  if (!delivery) {
    return next(
      new AppError("Delivery record not found.", 404, "DELIVERY_NOT_FOUND"),
    );
  }

  const userIdStr = req.user._id.toString();
  const isSender = delivery.senderId.toString() === userIdStr;
  const isRecipient = delivery.recipientId.toString() === userIdStr;
  const isAdmin = req.user.role === "admin";

  if (!isSender && !isRecipient && !isAdmin) {
    return next(
      new AppError("Not authorized to update this delivery.", 403, "FORBIDDEN"),
    );
  }

  const {
    status,
    message = "",
    locationText = "",
    courier,
    meetup,
    pickupAddress,
    dropoffAddress,
  } = req.body;

  if (status && !ALLOWED_STATUSES.includes(status)) {
    return next(
      new AppError("Invalid delivery status.", 400, "INVALID_DELIVERY_STATUS"),
    );
  }

  if (status === "delivered" && !isRecipient && !isAdmin) {
    return next(
      new AppError(
        "Only the recipient can confirm delivery completion.",
        403,
        "ONLY_RECIPIENT_CAN_CONFIRM",
      ),
    );
  }

  if (courier && typeof courier === "object") {
    delivery.courier = {
      ...(delivery.courier?.toObject
        ? delivery.courier.toObject()
        : delivery.courier),
      ...courier,
    };
  }

  if (meetup && typeof meetup === "object") {
    delivery.meetup = {
      ...(delivery.meetup?.toObject
        ? delivery.meetup.toObject()
        : delivery.meetup),
      ...meetup,
    };
  }

  if (pickupAddress && typeof pickupAddress === "object") {
    delivery.pickupAddress = {
      ...(delivery.pickupAddress?.toObject
        ? delivery.pickupAddress.toObject()
        : delivery.pickupAddress),
      ...pickupAddress,
    };
  }

  if (dropoffAddress && typeof dropoffAddress === "object") {
    delivery.dropoffAddress = {
      ...(delivery.dropoffAddress?.toObject
        ? delivery.dropoffAddress.toObject()
        : delivery.dropoffAddress),
      ...dropoffAddress,
    };
  }

  const nextStatus = status || delivery.status;
  delivery.status = nextStatus;

  delivery.webhookEventLogs.push({
    source: isAdmin ? "admin" : "user",
    status: nextStatus,
    message:
      message ||
      `Delivery updated to '${nextStatus}' by ${isAdmin ? "admin" : "participant"}`,
    locationText,
    occurredAt: new Date(),
  });

  await delivery.save();

  const io = req.app.get("io");
  if (io) {
    for (const pid of [
      delivery.senderId.toString(),
      delivery.recipientId.toString(),
    ]) {
      io.to(`user:${pid}`).emit("delivery:updated", {
        deliveryId: delivery._id,
        status: delivery.status,
        delivery,
      });
    }
  }

  return res.status(200).json({ ok: true, delivery });
});

// POST /api/deliveries/webhook
export const handleCourierWebhook = catchAsyncErrors(async (req, res, next) => {
  const configuredSecret = process.env.DELIVERY_WEBHOOK_SECRET;
  if (configuredSecret) {
    const providedSecret = req.headers["x-delivery-webhook-secret"];
    if (providedSecret !== configuredSecret) {
      return next(
        new AppError(
          "Invalid delivery webhook secret.",
          401,
          "INVALID_DELIVERY_WEBHOOK_SECRET",
        ),
      );
    }
  }

  const {
    deliveryId,
    trackingNumber,
    eventId = "",
    status,
    message = "",
    locationText = "",
  } = req.body;

  if (!status || !ALLOWED_STATUSES.includes(status)) {
    return next(
      new AppError(
        "Valid delivery status is required.",
        400,
        "INVALID_DELIVERY_STATUS",
      ),
    );
  }

  const query = deliveryId
    ? { _id: deliveryId }
    : trackingNumber
      ? { "courier.trackingNumber": String(trackingNumber).trim() }
      : null;

  if (!query) {
    return next(
      new AppError(
        "deliveryId or trackingNumber is required.",
        400,
        "MISSING_DELIVERY_IDENTIFIER",
      ),
    );
  }

  const delivery = await Delivery.findOne(query);
  if (!delivery) {
    return next(new AppError("Delivery not found.", 404, "DELIVERY_NOT_FOUND"));
  }

  if (
    eventId &&
    delivery.webhookEventLogs.some((log) => log.eventId === String(eventId))
  ) {
    return res.status(200).json({
      ok: true,
      received: true,
      idempotent: true,
      message: "Webhook event already logged.",
    });
  }

  delivery.status = status;
  delivery.webhookEventLogs.push({
    eventId: eventId ? String(eventId) : "",
    source: "webhook",
    status,
    message: message || `Courier status update: ${status}`,
    locationText,
    rawPayload: req.body,
    occurredAt: new Date(),
  });

  await delivery.save();

  const io = req.app.get("io");
  if (io) {
    for (const pid of [
      delivery.senderId.toString(),
      delivery.recipientId.toString(),
    ]) {
      io.to(`user:${pid}`).emit("delivery:updated", {
        deliveryId: delivery._id,
        status: delivery.status,
        delivery,
      });
    }
  }

  return res.status(200).json({ ok: true, received: true, delivery });
});
