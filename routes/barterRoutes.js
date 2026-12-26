import express from "express";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import requireVerifiedEmail from "../middlewares/requireVerifiedEmail.js";
import { uploadItemImages } from "../middlewares/upload.js";
import {
  uploadMultipleBuffersToCloudinary,
  deleteFromCloudinary,
} from "../utils/cloudinary.js";
import BarterOffer from "../models/BarterOffer.js";
import Item from "../models/Item.js";
import { acceptBarterOffer } from "../controllers/barterController.js";

const router = express.Router();

const normalizeIdArray = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {
      // single string ID
    }
    return raw.trim() ? [raw.trim()] : [];
  }
  return [];
};

// POST /api/barters/offers
const createBarterOffer = catchAsyncErrors(async (req, res, next) => {
  const {
    itemId,
    offeredCoins = 0,
    requestedCoins = 0,
    message = "",
  } = req.body;

  const offeredItemIds = normalizeIdArray(
    req.body.offeredItemIds ?? req.body["offeredItemIds[]"],
  );

  const targetItem = await Item.findById(itemId);
  if (!targetItem || targetItem.status !== "active") {
    return next(
      new AppError(
        "Target item is not available for barter offers.",
        404,
        "TARGET_ITEM_UNAVAILABLE",
      ),
    );
  }

  if (
    targetItem.listingType !== "barter" &&
    targetItem.listingType !== "both"
  ) {
    return next(
      new AppError(
        "This listing does not accept direct barter offers.",
        400,
        "NOT_BARTER_ITEM",
      ),
    );
  }

  if (targetItem.userId.toString() === req.user._id.toString()) {
    return next(
      new AppError(
        "You cannot send a barter offer on your own item.",
        400,
        "SELF_OFFER_NOT_ALLOWED",
      ),
    );
  }

  if (offeredItemIds.length > 0) {
    const validOffered = await Item.countDocuments({
      _id: { $in: offeredItemIds },
      userId: req.user._id,
      status: "active",
    });
    if (validOffered !== offeredItemIds.length) {
      return next(
        new AppError(
          "One or more offered items do not belong to you or are not active.",
          400,
          "INVALID_OFFERED_ITEMS",
        ),
      );
    }
  }

  const uploadedImages = req.files?.length
    ? await uploadMultipleBuffersToCloudinary(req.files, {
        folder: "project-barter/offers",
      })
    : [];

  try {
    const offer = await BarterOffer.create({
      fromUserId: req.user._id,
      toUserId: targetItem.userId,
      itemId: targetItem._id,
      offeredItemIds,
      offeredImages: uploadedImages,
      offeredCoins: Number(offeredCoins) || 0,
      requestedCoins: Number(requestedCoins) || 0,
      message,
    });

    return res.status(201).json({ ok: true, offer });
  } catch (err) {
    await Promise.all(
      uploadedImages.map((img) =>
        deleteFromCloudinary(img.publicId).catch(() => {}),
      ),
    );
    return next(err);
  }
});

// GET /api/barters/offers/me?box=received|sent|all
const getMyBarterOffers = catchAsyncErrors(async (req, res) => {
  const box = req.query.box || "all";
  const filter =
    box === "received"
      ? { toUserId: req.user._id }
      : box === "sent"
        ? { fromUserId: req.user._id }
        : {
            $or: [{ toUserId: req.user._id }, { fromUserId: req.user._id }],
          };

  if (req.query.status) {
    filter.status = req.query.status;
  }

  const offers = await BarterOffer.find(filter)
    .populate("fromUserId", "name avatar")
    .populate("toUserId", "name avatar")
    .populate("itemId", "title images status listingType")
    .populate("offeredItemIds", "title images status")
    .sort({ createdAt: -1 })
    .lean();

  return res.status(200).json({ ok: true, offers });
});

// POST /api/barters/offers/:offerId/reject
const rejectBarterOffer = catchAsyncErrors(async (req, res, next) => {
  const offer = await BarterOffer.findById(req.params.offerId);
  if (!offer) {
    return next(
      new AppError("Barter offer not found.", 404, "OFFER_NOT_FOUND"),
    );
  }

  if (offer.toUserId.toString() !== req.user._id.toString()) {
    return next(
      new AppError(
        "Only the item owner can reject this offer.",
        403,
        "FORBIDDEN",
      ),
    );
  }

  if (offer.status !== "pending") {
    return next(
      new AppError(
        "Only pending offers can be rejected.",
        409,
        "OFFER_NOT_PENDING",
      ),
    );
  }

  offer.status = "rejected";
  await offer.save();

  return res.status(200).json({ ok: true, offer });
});

// POST /api/barters/offers/:offerId/cancel
const cancelBarterOffer = catchAsyncErrors(async (req, res, next) => {
  const offer = await BarterOffer.findById(req.params.offerId);
  if (!offer) {
    return next(
      new AppError("Barter offer not found.", 404, "OFFER_NOT_FOUND"),
    );
  }

  if (offer.fromUserId.toString() !== req.user._id.toString()) {
    return next(
      new AppError(
        "Only the proposer can cancel this offer.",
        403,
        "FORBIDDEN",
      ),
    );
  }

  if (offer.status !== "pending") {
    return next(
      new AppError(
        "Only pending offers can be cancelled.",
        409,
        "OFFER_NOT_PENDING",
      ),
    );
  }

  offer.status = "cancelled";
  await offer.save();

  return res.status(200).json({ ok: true, offer });
});

router.get("/offers/me", isAuthenticatedUser, getMyBarterOffers);
router.post(
  "/offers",
  isAuthenticatedUser,
  requireVerifiedEmail,
  uploadItemImages,
  createBarterOffer,
);
router.post(
  "/offers/:offerId/accept",
  isAuthenticatedUser,
  requireVerifiedEmail,
  acceptBarterOffer,
);
router.post(
  "/offers/:offerId/reject",
  isAuthenticatedUser,
  requireVerifiedEmail,
  rejectBarterOffer,
);
router.post(
  "/offers/:offerId/cancel",
  isAuthenticatedUser,
  requireVerifiedEmail,
  cancelBarterOffer,
);

export default router;
