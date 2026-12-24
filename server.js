import dotenv from "dotenv";
dotenv.config({ path: "./config/config.env" });

import http from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import mongoSanitize from "express-mongo-sanitize";
import { Server } from "socket.io";

import { connectDB } from "./config/dbConnect.js";
import errorMiddleware, { AppError } from "./middlewares/errors.js";
import authRoutes from "./routes/authRoutes.js";
import coinRoutes from "./routes/coinRoutes.js";
import itemRoutes from "./routes/itemRoutes.js";
import barterRoutes from "./routes/barterRoutes.js";
import auctionRoutes from "./routes/auctionRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import deliveryRoutes from "./routes/deliveryRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import { handleStripeWebhook } from "./controllers/coinController.js";
import { startAuctionSettlementWorker } from "./workers/auctionSettlementWorker.js";

const app = express();
app.set("trust proxy", 1);

const server = http.createServer(app);

const allowedOrigins = [process.env.CLIENT_URL, "http://localhost:5173"].filter(
  Boolean,
);

const isOriginAllowed = (origin, callback) => {
  if (!origin || allowedOrigins.includes(origin)) {
    return callback(null, true);
  }
  return callback(
    new AppError(
      `Origin not allowed by CORS: ${origin}`,
      403,
      "CORS_FORBIDDEN",
    ),
  );
};

const io = new Server(server, {
  cors: {
    origin: isOriginAllowed,
    credentials: true,
  },
});

// Make `io` accessible in controllers via `req.app.get("io")`
app.set("io", io);

app.use(helmet());
app.use(
  cors({
    origin: isOriginAllowed,
    credentials: true,
  }),
);

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

app.use(compression());
app.use(cookieParser());

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

// MUST stay before express.json() so Stripe signature verification gets raw bytes
app.post(
  "/api/webhooks/stripe",
  express.raw({ type: "application/json" }),
  handleStripeWebhook,
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Express 5 safe MongoDB operator sanitization
app.use((req, res, next) => {
  if (req.body) mongoSanitize.sanitize(req.body);
  if (req.params) mongoSanitize.sanitize(req.params);
  if (req.query) {
    for (const key of Object.keys(req.query)) {
      if (key.startsWith("$") || key.includes(".")) {
        delete req.query[key];
      } else if (
        typeof req.query[key] === "object" &&
        req.query[key] !== null
      ) {
        mongoSanitize.sanitize(req.query[key]);
      }
    }
  }
  next();
});

// app.get("/api/health", (req, res) => {
//   res.json({ ok: true, project: "Project Barter" });
// });
app.get("/api/health", (req, res) => {
  res.status(200).json({
    ok: true,
    status: "healthy",
    uptime: process.uptime(),
  });
});

// Feature routes
app.use("/api/auth", authRoutes);
app.use("/api/coins", coinRoutes);
app.use("/api/items", itemRoutes);
app.use("/api/barters", barterRoutes);
app.use("/api/auctions", auctionRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/deliveries", deliveryRoutes);
app.use("/api/admin", adminRoutes);

// Forward unknown routes to errorMiddleware with a 404 AppError
app.use((req, res, next) => {
  next(
    new AppError(
      `Route not found: ${req.method} ${req.originalUrl}`,
      404,
      "NOT_FOUND",
    ),
  );
});

// Centralized error handler (must stay after all routes and 404 middleware)
app.use(errorMiddleware);

io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);

  socket.on("join:user", (userId) => {
    if (userId) socket.join(`user:${userId}`);
  });

  socket.on("join:auction", (itemId) => {
    if (itemId) socket.join(`auction:${itemId}`);
  });

  socket.on("leave:auction", (itemId) => {
    if (itemId) socket.leave(`auction:${itemId}`);
  });

  socket.on("join:conversation", (conversationId) => {
    if (conversationId) socket.join(`conversation:${conversationId}`);
  });

  socket.on("leave:conversation", (conversationId) => {
    if (conversationId) socket.leave(`conversation:${conversationId}`);
  });

  socket.on("typing:start", ({ conversationId, userId }) => {
    if (conversationId) {
      socket
        .to(`conversation:${conversationId}`)
        .emit("typing:start", { conversationId, userId });
    }
  });

  socket.on("typing:stop", ({ conversationId, userId }) => {
    if (conversationId) {
      socket
        .to(`conversation:${conversationId}`)
        .emit("typing:stop", { conversationId, userId });
    }
  });
});

const PORT = process.env.PORT || 5000;
let settlementTimer = null;

const startServer = async () => {
  await connectDB();
  settlementTimer = startAuctionSettlementWorker(io);
  server.listen(PORT, () => {
    console.log(`Project Barter backend running on port ${PORT}`);
  });
};

startServer();

process.on("unhandledRejection", (err) => {
  console.error("Unhandled Rejection:", err);
  if (settlementTimer) clearInterval(settlementTimer);
  server.close(() => process.exit(1));
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
  if (settlementTimer) clearInterval(settlementTimer);
  process.exit(1);
});

const shutdown = (signal) => {
  console.log(`${signal} received. Closing server gracefully...`);
  if (settlementTimer) clearInterval(settlementTimer);
  server.close(() => {
    console.log("HTTP server closed.");
    process.exit(0);
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
