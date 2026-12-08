import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  getConversationMessages,
  getUnreadMessageStats,
  markConversationMessagesAsRead,
  sendMessage,
} from "../controllers/message.controller.js";

const router = express.Router();
router.get("/unread/stats", protect, getUnreadMessageStats);
router.patch("/:conversationId/read", protect, markConversationMessagesAsRead);
router.post("/:conversationId", protect, sendMessage);
router.get("/:conversationId", protect, getConversationMessages);
export default router;
