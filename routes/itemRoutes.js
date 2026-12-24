import express from "express";
import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import requireVerifiedEmail from "../middlewares/requireVerifiedEmail.js";
import { uploadItemImages } from "../middlewares/upload.js";
import Item from "../models/Item.js";
import {
  uploadMultipleBuffersToCloudinary,
  deleteFromCloudinary,
} from "../utils/cloudinary.js";
import {
  createItem,
  getItems,
  deleteItem,
} from "../controllers/itemController.js";

const router = express.Router();

// GET /api/items/:id
const getItemById = catchAsyncErrors(async (req, res, next) => {
  const item = await Item.findById(req.params.id)
    .populate("userId", "name avatar location isEmailVerified")
    .populate("highestBidderId", "name avatar")
    .lean();

  if (!item) {
    return next(new AppError("Item not found.", 404, "ITEM_NOT_FOUND"));
  }

  return res.status(200).json({ ok: true, item });
});

// PATCH /api/items/:id
const updateItem = catchAsyncErrors(async (req, res, next) => {
  const item = await Item.findById(req.params.id);
  if (!item) {
    return next(new AppError("Item not found.", 404, "ITEM_NOT_FOUND"));
  }

  const isOwner = item.userId.toString() === req.user._id.toString();
  const isAdmin = req.user.role === "admin";
  if (!isOwner && !isAdmin) {
    return next(
      new AppError("Not authorized to update this item.", 403, "FORBIDDEN"),
    );
  }

  if (item.status === "locked" || item.status === "completed") {
    return next(
      new AppError(
        "Locked or completed items cannot be edited.",
        409,
        "ITEM_NOT_EDITABLE",
      ),
    );
  }

  const allowedFields = [
    "title",
    "description",
    "category",
    "condition",
    "estimatedCoinValue",
    "desiredTradeNotes",
    "location",
    "shipping",
    "status",
  ];

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      item[field] = req.body[field];
    }
  }

  const newlyUploaded = req.files?.length
    ? await uploadMultipleBuffersToCloudinary(req.files, {
        folder: "project-barter/items",
      })
    : [];

  if (newlyUploaded.length > 0) {
    const combinedImages = [...(item.images || []), ...newlyUploaded];
    if (combinedImages.length > 5) {
      await Promise.all(
        newlyUploaded.map((img) =>
          deleteFromCloudinary(img.publicId).catch(() => {}),
        ),
      );
      return next(
        new AppError(
          "An item can have at most 5 images total.",
          400,
          "MAX_IMAGES_EXCEEDED",
        ),
      );
    }
    item.images = combinedImages;
  }

  await item.save();
  return res.status(200).json({ ok: true, item });
});

router
  .route("/")
  .get(getItems)
  .post(
    isAuthenticatedUser,
    requireVerifiedEmail,
    uploadItemImages,
    createItem,
  );

router
  .route("/:id")
  .get(getItemById)
  .patch(
    isAuthenticatedUser,
    requireVerifiedEmail,
    uploadItemImages,
    updateItem,
  )
  .delete(isAuthenticatedUser, deleteItem);

export default router;
