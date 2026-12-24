import catchAsyncErrors from "../middlewares/catchAsyncErrors.js";
import { AppError } from "../middlewares/errors.js";
import Item from "../models/Item.js";
import {
  uploadMultipleBuffersToCloudinary,
  deleteFromCloudinary,
} from "../utils/cloudinary.js";

// POST /api/items
export const createItem = catchAsyncErrors(async (req, res, next) => {
  const uploadedImages = req.files?.length
    ? await uploadMultipleBuffersToCloudinary(req.files, {
        folder: "project-barter/items",
      })
    : [];

  try {
    const isAuction =
      req.body.listingType === "auction" || req.body.listingType === "both";
    const startingBid = Number(req.body.startingBid) || 0;

    const item = await Item.create({
      ...req.body,
      userId: req.user._id,
      images: uploadedImages,
      currentBid: isAuction ? startingBid : 0,
      status: "active",
    });

    return res.status(201).json({ ok: true, item });
  } catch (err) {
    await Promise.all(
      uploadedImages.map((img) =>
        deleteFromCloudinary(img.publicId).catch(() => {}),
      ),
    );
    return next(err);
  }
});

// GET /api/items
export const getItems = catchAsyncErrors(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const filter = { status: "active" };

  if (req.query.listingType) filter.listingType = req.query.listingType;
  if (req.query.category) filter.category = req.query.category;
  if (req.query.condition) filter.condition = req.query.condition;
  if (req.query.search) {
    filter.$text = { $search: String(req.query.search).trim() };
  }

  const [items, total] = await Promise.all([
    Item.find(filter)
      .populate("userId", "name avatar location isEmailVerified")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Item.countDocuments(filter),
  ]);

  return res.status(200).json({
    ok: true,
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// DELETE /api/items/:id
export const deleteItem = catchAsyncErrors(async (req, res, next) => {
  const item = await Item.findById(req.params.id);
  if (!item) {
    return next(new AppError("Item not found.", 404, "ITEM_NOT_FOUND"));
  }

  const isOwner = item.userId.toString() === req.user._id.toString();
  const isAdmin = req.user.role === "admin";
  if (!isOwner && !isAdmin) {
    return next(
      new AppError("Not authorized to delete this item.", 403, "FORBIDDEN"),
    );
  }

  if (item.status === "locked" || item.bidCount > 0) {
    return next(
      new AppError(
        "Cannot delete an item with active bids or a locked trade.",
        409,
        "ITEM_IN_USE",
      ),
    );
  }

  await Promise.all(
    (item.images || []).map((img) =>
      deleteFromCloudinary(img.publicId).catch(() => {}),
    ),
  );

  await item.deleteOne();
  return res.status(200).json({ ok: true, message: "Item deleted." });
});
