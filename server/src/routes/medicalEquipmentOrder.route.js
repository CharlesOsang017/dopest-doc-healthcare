import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  createMedicalEquipmentOrderController,
  getMyMedicalEquipmentOrdersController,
  getIncomingMedicalEquipmentOrdersController,
  getMedicalEquipmentOrderDetailsController,
  getMedicalEquipmentOrderAuditHistoryController,
  acceptMedicalEquipmentOrderController,
  rejectMedicalEquipmentOrderController,
  updateMedicalEquipmentOrderProgressController,
  cancelMedicalEquipmentOrderController,
  approveMedicalEquipmentOrderController,
  rejectMedicalEquipmentOrderApprovalController,
} from "../controllers/medicalEquipmentOrder.controller.js";

const router = express.Router();

router.use(protect);

// HOSPITAL: CREATE ORDER
router.post("/", createMedicalEquipmentOrderController);

// HOSPITAL: GET MY ORDERS
router.get("/my", getMyMedicalEquipmentOrdersController);

// SUPPLIER: GET INCOMING ORDERS
router.get("/incoming", getIncomingMedicalEquipmentOrdersController);

// ORDER AUDIT HISTORY
router.get(
  "/:orderId/audit-history",
  getMedicalEquipmentOrderAuditHistoryController,
);

// SUPPLIER: ACCEPT OR REJECT ORDER
router.patch("/:orderId/accept", acceptMedicalEquipmentOrderController);
router.patch("/:orderId/reject", rejectMedicalEquipmentOrderController);

// SUPPLIER: UPDATE ORDER PROGRESS
router.patch(
  "/:orderId/progress",
  updateMedicalEquipmentOrderProgressController,
);

// HOSPITAL: APPROVE OR REJECT ORDER APPROVAL
router.patch("/:orderId/approve", approveMedicalEquipmentOrderController);
router.patch(
  "/:orderId/approval-reject",
  rejectMedicalEquipmentOrderApprovalController,
);

// HOSPITAL: CANCEL ORDER
router.patch("/:orderId/cancel", cancelMedicalEquipmentOrderController);

// GET ORDER DETAILS (keep this after the specific routes)
router.get("/:orderId", getMedicalEquipmentOrderDetailsController);

export default router;
