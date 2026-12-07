import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createLaboratoryAvailability,
  deactivateLaboratoryAvailability,
  deleteLaboratoryAvailability,
  getAvailableLaboratorySessions,
  getMyLaboratoryAvailability,
  reactivateLaboratoryAvailability,
  updateLaboratoryAvailability,
} from "../controllers/laboratoryAvailability.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryAvailability);
router.get("/my", protect, getMyLaboratoryAvailability);
router.get("/available-sessions", protect, getAvailableLaboratorySessions);
router.patch("/:availabilityId", protect, updateLaboratoryAvailability);
router.patch(
  "/:availabilityId/deactivate",
  protect,
  deactivateLaboratoryAvailability,
);
router.patch(
  "/:availabilityId/reactivate",
  protect,
  reactivateLaboratoryAvailability,
);
router.delete("/:availabilityId", protect, deleteLaboratoryAvailability);
export default router;
