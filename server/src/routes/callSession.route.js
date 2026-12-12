import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  initiateCall,
  getMyCallSessions,
  getCallSessionById,
  acceptCall,
  rejectCall,
  cancelCall,
  endCall,
  markCallAsMissed,
} from "../controllers/callSession.controller.js";

const router = express.Router();

router.post("/initiate", protect, initiateCall);
router.get("/my", protect, getMyCallSessions);
router.patch("/:callId/reject", protect, rejectCall);
router.patch("/:callId/accept", protect, acceptCall);
router.patch("/:callId/cancel", protect, cancelCall);
router.patch("/:callId/end", protect, endCall);
router.patch("/:callId/missed", protect, markCallAsMissed);
router.get("/:callId", protect, getCallSessionById);

export default router;
