import express from "express";
import {
  verifyWhatsAppWebhook,
  receiveWhatsAppWebhook,
  testWhatsAppMessage,
} from "../controllers/whatsappWebhook.controller.js";
import { protect, authorizeRoles } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/webhook", verifyWhatsAppWebhook);
router.post("/webhook", receiveWhatsAppWebhook);

router.post(
  "/test-message",
  protect,
  authorizeRoles("admin"),
  testWhatsAppMessage,
);

export default router;
