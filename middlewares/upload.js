import multer from "multer";
import { AppError } from "../utils/errorHandler.js";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(file.mimetype)) {
    return cb(
      new AppError(
        "Only JPEG, PNG, and WebP images are allowed.",
        400,
        "INVALID_FILE_TYPE",
      ),
      false,
    );
  }
  cb(null, true);
};

export const uploadSingleAvatar = multer({
  storage,
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB limit for avatars
}).single("avatar");

export const uploadItemImages = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB per image
}).array("images", 5); // Max 5 images per barter/auction item
