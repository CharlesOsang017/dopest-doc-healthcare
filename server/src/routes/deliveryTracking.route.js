import express from "express";

import {
  getMyAssignedDeliveries,
  updateDeliveryLocation,
  getDeliveryTracking,
  getDeliveryLocationHistory,
} from "../controllers/deliveryTracking.controller.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/my-deliveries", protect, getMyAssignedDeliveries);

router.post("/:orderId/location", protect, updateDeliveryLocation);

router.get("/:orderId/history", protect, getDeliveryLocationHistory);

router.get("/:orderId", protect, getDeliveryTracking);

export default router;
