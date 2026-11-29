import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  cancelLaboratoryOrder,
  createLaboratoryOrder,
  getLaboratoryOrderStatistics,
  getMyLaboratoryOrders,
  getMyPatientLaboratoryOrders,
  updateLaboratoryOrderProgress,
  updateLaboratoryOrderStatus,
} from "../controllers/laboratoryOrder.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryOrder);
router.get("/my", protect, getMyLaboratoryOrders);
router.get("/statistics", protect, getLaboratoryOrderStatistics);
router.patch("/:orderId/status", protect, updateLaboratoryOrderStatus);
router.patch("/:orderId/progress", protect, updateLaboratoryOrderProgress);
router.get("/patient/my", protect, getMyPatientLaboratoryOrders);
router.patch("/:orderId/cancel", protect, cancelLaboratoryOrder);

export default router;
