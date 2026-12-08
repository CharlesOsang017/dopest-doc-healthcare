import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  createOrGetConversation,
  getMyConversations,
  getConversationById,
} from "../controllers/conversation.controller.js";

const router = express.Router();

router.post("/", protect, createOrGetConversation);

router.get("/my", protect, getMyConversations);

router.get("/:conversationId", protect, getConversationById);

export default router;
