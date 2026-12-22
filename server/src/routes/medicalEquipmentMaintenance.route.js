import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  createMedicalEquipmentMaintenanceController,
  getMyMedicalEquipmentMaintenanceController,
  getMedicalEquipmentMaintenanceDetailsController,
  updateMedicalEquipmentMaintenanceScheduleController,
  assignMedicalEquipmentMaintenanceTechnicianController,
  updateMedicalEquipmentMaintenanceStatusController,
  updateMedicalEquipmentMaintenanceCostsController,
  getMedicalEquipmentMaintenanceAuditHistoryController,
} from "../controllers/medicalEquipmentMaintenance.controller.js";

const router = express.Router();

router.use(protect);

router.get("/my", getMyMedicalEquipmentMaintenanceController);

router.post("/", createMedicalEquipmentMaintenanceController);

router.patch(
  "/:maintenanceId/schedule",
  updateMedicalEquipmentMaintenanceScheduleController,
);

router.patch(
  "/:maintenanceId/assign-technician",
  assignMedicalEquipmentMaintenanceTechnicianController,
);

router.patch(
  "/:maintenanceId/status",
  updateMedicalEquipmentMaintenanceStatusController,
);
router.patch(
  "/:maintenanceId/costs",
  updateMedicalEquipmentMaintenanceCostsController,
);
router.get(
  "/:maintenanceId/history",
  getMedicalEquipmentMaintenanceAuditHistoryController,
);
router.get("/:maintenanceId", getMedicalEquipmentMaintenanceDetailsController);

export default router;
