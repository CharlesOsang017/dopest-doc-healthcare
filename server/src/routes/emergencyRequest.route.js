import express from "express";
import {
  acceptEmergencyRequest,
  cancelEmergencyRequest,
  createEmergencyRequest,
  getAvailableEmergencyRequests,
  getEmergencyRequestById,
  getMyAssignedEmergencyRequests,
  getMyEmergencyProviderResponses,
  getMyEmergencyRequests,
  getMyEmergencyRequestStats,
  rejectEmergencyRequest,
  resolveEmergencyRequest,
  startEmergencyAssistance,
} from "../controllers/emergencyRequest.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/", protect, createEmergencyRequest);
router.get("/my", protect, getMyEmergencyRequests);
router.get("/available", protect, getAvailableEmergencyRequests);
router.get("/my/assigned", protect, getMyAssignedEmergencyRequests);
router.get("/my/stats", protect, getMyEmergencyRequestStats);
router.get("/my/responses", protect, getMyEmergencyProviderResponses);
router.patch("/:requestId/cancel", protect, cancelEmergencyRequest);
router.patch("/:requestId/accept", protect, acceptEmergencyRequest);
router.patch("/:requestId/start", protect, startEmergencyAssistance);
router.patch("/:requestId/resolve", protect, resolveEmergencyRequest);
router.patch("/:requestId/reject", protect, rejectEmergencyRequest);
router.get("/:requestId", protect, getEmergencyRequestById);

export default router;
