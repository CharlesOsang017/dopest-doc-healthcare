import express from "express";
import {
  acceptPharmacyOrder,
  assignPharmacyOrderCourier,
  cancelPharmacyOrder,
  createPharmacyOrder,
  getMyPharmacyOrders,
  getPharmacyIncomingOrders,
  getPharmacyOrderAuditHistory,
  getPharmacyOrderAuditStatistics,
  getPharmacyOrderById,
  getPharmacyOrderStatistics,
  rejectPharmacyOrder,
  updatePharmacyOrderProgress,
} from "../controllers/pharmacyOrder.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/", protect, createPharmacyOrder);

router.get("/my", protect, getMyPharmacyOrders);
router.get("/pharmacy", protect, getPharmacyIncomingOrders);
router.get("/statistics", protect, getPharmacyOrderStatistics);
router.get("/audit/statistics", protect, getPharmacyOrderAuditStatistics);

router.patch("/:orderId/accept", protect, acceptPharmacyOrder);
router.patch("/:orderId/reject", protect, rejectPharmacyOrder);

router.patch("/:orderId/assign-courier", protect, assignPharmacyOrderCourier);

router.patch("/:orderId/progress", protect, updatePharmacyOrderProgress);
router.patch("/:orderId/cancel", protect, cancelPharmacyOrder);

router.get("/:orderId/audit", protect, getPharmacyOrderAuditHistory);
router.get("/:orderId", protect, getPharmacyOrderById);

export default router;
