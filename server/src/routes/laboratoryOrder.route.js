import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  cancelLaboratoryOrder,
  createLaboratoryOrder,
  createLaboratoryResult,
  createLaboratoryResultAmendment,
  getLaboratoryAmendmentStatistics,
  getLaboratoryOrderAuditHistory,
  getLaboratoryOrderAuditStatistics,
  getLaboratoryOrderById,
  getLaboratoryOrderStatistics,
  getLaboratoryResultAmendments,
  getMyLaboratoryOrders,
  getMyLaboratoryResults,
  getMyPatientLaboratoryOrders,
  getMyPatientLaboratoryResults,
  updateLaboratoryOrderProgress,
  updateLaboratoryOrderStatus,
} from "../controllers/laboratoryOrder.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryOrder);
router.get("/my", protect, getMyLaboratoryOrders);
router.get("/patient/my", protect, getMyPatientLaboratoryOrders);
router.get("/patient/results", protect, getMyPatientLaboratoryResults);
router.get("/statistics", protect, getLaboratoryOrderStatistics);
router.get("/my/results", protect, getMyLaboratoryResults);
router.get("/amendments/statistics", protect, getLaboratoryAmendmentStatistics);
router.get("/audit/statistics", protect, getLaboratoryOrderAuditStatistics);
router.patch("/:orderId/status", protect, updateLaboratoryOrderStatus);
router.patch("/:orderId/progress", protect, updateLaboratoryOrderProgress);
router.patch("/:orderId/cancel", protect, cancelLaboratoryOrder);
router.post("/:orderId/results", protect, createLaboratoryResult);
router.get("/:orderId/audit", protect, getLaboratoryOrderAuditHistory);
router.get("/:orderId", protect, getLaboratoryOrderById);
router.post(
  "/results/:resultId/amendments",
  protect,
  createLaboratoryResultAmendment,
);
router.get(
  "/results/:resultId/amendments",
  protect,
  getLaboratoryResultAmendments,
);
router.get("/amendments/statistics", protect, getLaboratoryAmendmentStatistics);
export default router;
