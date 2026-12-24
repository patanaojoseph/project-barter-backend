import express from "express";
import { isAuthenticatedUser } from "../middlewares/auth.js";
import requireVerifiedEmail from "../middlewares/requireVerifiedEmail.js";
import {
  getMyConversations,
  getOrCreateConversation,
  getConversationMessages,
  sendConversationMessage,
  markConversationRead,
} from "../controllers/chatController.js";

const router = express.Router();

router.use(isAuthenticatedUser);

router.get("/conversations", getMyConversations);
router.post("/conversations", requireVerifiedEmail, getOrCreateConversation);
router.get("/conversations/:conversationId/messages", getConversationMessages);
router.post(
  "/conversations/:conversationId/messages",
  requireVerifiedEmail,
  sendConversationMessage,
);
router.patch("/conversations/:conversationId/read", markConversationRead);

export default router;
