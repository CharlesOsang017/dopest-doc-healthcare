import express from "express";
import {
  getMyEmergencyAvailability,
  updateEmergencyAvailability,
} from "../controllers/emergencyAvailability.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/me", protect, getMyEmergencyAvailability);
router.put("/me", protect, updateEmergencyAvailability);

export default router;
