import express from "express";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import {
  getMyDeliveries,
  getDeliveryById,
  updateDeliveryStatus,
  handleCourierWebhook,
} from "../controllers/deliveryController.js";

const router = express.Router();

router.post("/webhook", handleCourierWebhook);
router.get("/me", isAuthenticatedUser, getMyDeliveries);
router.get("/:id", isAuthenticatedUser, getDeliveryById);
router.patch("/:id/status", isAuthenticatedUser, updateDeliveryStatus);

export default router;
