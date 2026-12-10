import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  getMyNotifications,
  getNotificationById,
  getUnreadNotificationStats,
  markNotificationAsRead,
} from "../controllers/notification.controller.js";

const router = express.Router();

router.get("/", protect, getMyNotifications);
router.get("/unread/stats", protect, getUnreadNotificationStats);
router.patch("/:notificationId/read", protect, markNotificationAsRead);
router.get("/:notificationId", protect, getNotificationById);

export default router;
