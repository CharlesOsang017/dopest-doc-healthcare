import express from "express";
import {
  createHospitalProcurementOrderController,
  getMyHospitalProcurementOrders,
  getIncomingHospitalProcurementOrders,
  acceptHospitalProcurementOrder,
  rejectHospitalProcurementOrder,
  updateHospitalProcurementProgress,
  cancelHospitalProcurementOrder,
  getHospitalProcurementOrderDetails,
  getHospitalProcurementAuditHistory,
  getHospitalProcurementAnalyticsReport,
} from "../controllers/hospitalProcurement.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

// Hospital procurement
router.post("/", createHospitalProcurementOrderController);
router.get("/my", getMyHospitalProcurementOrders);
router.get("/incoming", getIncomingHospitalProcurementOrders);
router.get("/analytics", getHospitalProcurementAnalyticsReport);

// Specific order routes
router.get("/:orderId/audit-history", getHospitalProcurementAuditHistory);
router.patch("/:orderId/cancel", cancelHospitalProcurementOrder);
router.patch("/:orderId/accept", acceptHospitalProcurementOrder);
router.patch("/:orderId/reject", rejectHospitalProcurementOrder);
router.patch("/:orderId/progress", updateHospitalProcurementProgress);

// Keep the generic order route last
router.get("/:orderId", getHospitalProcurementOrderDetails);

export default router;
