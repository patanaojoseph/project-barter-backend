import { v2 as cloudinary } from "cloudinary";
import { AppError } from "./errorHandler.js";

const ensureCloudinaryConfig = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError(
      "Cloudinary configuration is incomplete (missing CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET).",
      500,
      "CLOUDINARY_CONFIG_MISSING",
    );
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
};

/**
 * Uploads a single image buffer to Cloudinary using a write stream.
 * @param {Buffer} fileBuffer - Multer memoryStorage file buffer (`req.file.buffer`)
 * @param {Object} [options]
 * @param {string} [options.folder="project-barter/general"] - Target Cloudinary folder
 * @param {Array} [options.transformation] - Optional Cloudinary transformations
 * @returns {Promise<{ url: string, publicId: string }>}
 */
export const uploadBufferToCloudinary = (
  fileBuffer,
  { folder = "project-barter/general", transformation = [] } = {},
) => {
  return new Promise((resolve, reject) => {
    try {
      ensureCloudinaryConfig();
    } catch (configError) {
      return reject(configError);
    }

    if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
      return reject(
        new AppError(
          "Invalid or missing image file buffer.",
          400,
          "INVALID_FILE_BUFFER",
        ),
      );
    }

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        ...(transformation.length > 0 ? { transformation } : {}),
      },
      (error, result) => {
        if (error) {
          return reject(
            new AppError(
              `Cloudinary upload failed: ${error.message}`,
              502,
              "CLOUDINARY_UPLOAD_ERROR",
            ),
          );
        }

        if (!result?.secure_url || !result?.public_id) {
          return reject(
            new AppError(
              "Cloudinary did not return a valid asset URL.",
              502,
              "CLOUDINARY_INCOMPLETE_RESPONSE",
            ),
          );
        }

        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        });
      },
    );

    uploadStream.end(fileBuffer);
  });
};

/**
 * Uploads multiple files from Multer (`req.files`) in parallel.
 * @param {Array<Object>} files - Array of Multer file objects (`req.files`)
 * @param {Object} [options]
 * @returns {Promise<Array<{ url: string, publicId: string }>>}
 */
export const uploadMultipleBuffersToCloudinary = async (
  files = [],
  options = {},
) => {
  if (!Array.isArray(files) || files.length === 0) {
    return [];
  }

  return Promise.all(
    files.map((file) => uploadBufferToCloudinary(file.buffer, options)),
  );
};

/**
 * Deletes an asset from Cloudinary by `public_id`.
 * @param {string} [publicId]
 * @returns {Promise<void>}
 */
export const deleteFromCloudinary = async (publicId) => {
  if (!publicId) return;

  ensureCloudinaryConfig();

  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    });
  } catch (error) {
    throw new AppError(
      `Failed to delete image from Cloudinary: ${error.message}`,
      502,
      "CLOUDINARY_DELETE_ERROR",
    );
  }
};

export default cloudinary;
