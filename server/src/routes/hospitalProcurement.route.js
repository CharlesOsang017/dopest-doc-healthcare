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
} from "../controllers/hospitalProcurement.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

// Hospital procurement
router.post("/", createHospitalProcurementOrderController);
router.get("/my", getMyHospitalProcurementOrders);
router.get("/:orderId", getHospitalProcurementOrderDetails);
router.get("/:orderId/audit-history", getHospitalProcurementAuditHistory);
router.patch("/:orderId/cancel", cancelHospitalProcurementOrder);

// Pharmacy procurement management
router.get("/incoming", getIncomingHospitalProcurementOrders);
router.patch("/:orderId/accept", acceptHospitalProcurementOrder);
router.patch("/:orderId/reject", rejectHospitalProcurementOrder);
router.patch("/:orderId/progress", updateHospitalProcurementProgress);

export default router;
