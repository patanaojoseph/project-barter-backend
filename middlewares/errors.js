export class AppError extends Error {
  constructor(message, statusCode = 500, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

const formatMulterError = (err) => {
  switch (err.code) {
    case "LIMIT_FILE_SIZE":
      return {
        message: "Uploaded file exceeds the maximum allowed size limit.",
        code: "FILE_TOO_LARGE",
      };
    case "LIMIT_FILE_COUNT":
      return {
        message: "Too many files uploaded. Maximum 5 images allowed per item.",
        code: "TOO_MANY_FILES",
      };
    case "LIMIT_UNEXPECTED_FILE":
      return {
        message:
          "Unexpected upload field or too many files sent for the field.",
        code: "UNEXPECTED_FILE_FIELD",
      };
    default:
      return {
        message: err.message || "File upload failed.",
        code: err.code || "UPLOAD_ERROR",
      };
  }
};

const errorMiddleware = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal Server Error";
  let code = err.code || undefined;
  let errors = err.errors || undefined;

  // 1. Mongoose invalid ObjectId (e.g., /api/items/not-a-valid-id)
  if (err.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  }

  // 2. Mongoose duplicate key (e.g., email already registered)
  if (err.code === 11000) {
    statusCode = 409;
    const field =
      Object.keys(err.keyValue || {})[0] ||
      Object.keys(err.keyPattern || {})[0] ||
      "field";
    message = `Duplicate value for ${field}. Please use another value.`;
  }

  // 3. Mongoose schema validation error
  if (err.name === "ValidationError") {
    statusCode = 400;
    errors = Object.values(err.errors || {}).map((val) => ({
      path: val.path,
      message: val.message,
    }));
    message = errors.map((e) => e.message).join(", ") || "Validation failed";
  }

  // 4. JWT errors
  if (err.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid authentication token. Please log in again.";
  }

  if (err.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Your session has expired. Please log in again.";
  }

  // 5. Zod validation error (if thrown directly instead of via safeParse)
  if (err.name === "ZodError" && Array.isArray(err.issues)) {
    statusCode = 400;
    message = "Validation failed";
    errors = err.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
  }

  // 6. Multer file upload errors (file size, file count, unexpected field)
  if (err.name === "MulterError") {
    statusCode = 400;
    const formatted = formatMulterError(err);
    message = formatted.message;
    code = formatted.code;
  }

  if (process.env.NODE_ENV !== "production") {
    console.error("[Error Middleware]:", err);
  }

  const response = {
    ok: false,
    message,
    ...(code ? { code } : {}),
    ...(errors ? { errors } : {}),
  };

  if (process.env.NODE_ENV !== "production") {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

export default errorMiddleware;
