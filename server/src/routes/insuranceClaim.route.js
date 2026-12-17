import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  createInsuranceClaim,
  getMyInsuranceClaims,
  getInsuranceClaimById,
  getPendingInsuranceClaims,
  reviewInsuranceClaim,
  cancelInsuranceClaim,
  markInsuranceClaimAsPaid,
} from "../controllers/insuranceClaim.controller.js";

const router = express.Router();

router.use(protect);

// Patient routes
router.post("/", createInsuranceClaim);
router.get("/my", getMyInsuranceClaims);
router.patch("/:claimId/cancel", cancelInsuranceClaim);

// Admin routes
router.get("/admin/pending", getPendingInsuranceClaims);
router.patch("/:claimId/review", reviewInsuranceClaim);
router.patch("/:claimId/pay", markInsuranceClaimAsPaid);

// Shared detail route
router.get("/:claimId", getInsuranceClaimById);

export default router;
