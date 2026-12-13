import express from "express";
import {
  cancelEmergencyRequest,
  createEmergencyRequest,
  getEmergencyRequestById,
  getMyEmergencyRequests,
} from "../controllers/emergencyRequest.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/", protect, createEmergencyRequest);
router.get("/my", protect, getMyEmergencyRequests);
router.patch("/:requestId/cancel", protect, cancelEmergencyRequest);
router.get("/:requestId", protect, getEmergencyRequestById);

export default router;
