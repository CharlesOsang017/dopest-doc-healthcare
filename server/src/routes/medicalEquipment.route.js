import express from "express";
import {
  createMedicalEquipmentController,
  getMyMedicalEquipmentController,
  getMedicalEquipmentCatalogController,
  getMedicalEquipmentByIdController,
  updateMedicalEquipmentController,
  deleteMedicalEquipmentController,
  getPendingMedicalEquipmentController,
  reviewMedicalEquipmentController,
} from "../controllers/medicalEquipment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public catalog — no authentication required.
router.get("/catalog", getMedicalEquipmentCatalogController);
router.get("/catalog/:equipmentId", getMedicalEquipmentByIdController);

// Authentication required below this point.
router.use(protect);

// Supplier equipment management.
router.post("/", createMedicalEquipmentController);
router.get("/my", getMyMedicalEquipmentController);
router.patch("/:equipmentId", updateMedicalEquipmentController);
router.delete("/:equipmentId", deleteMedicalEquipmentController);

// Administrator equipment approval.
router.get("/admin/pending", getPendingMedicalEquipmentController);
router.patch("/admin/:equipmentId/review", reviewMedicalEquipmentController);

export default router;
