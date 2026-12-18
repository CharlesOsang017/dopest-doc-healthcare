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
  getProviderInsuranceClaims,
  assessProviderInsuranceClaim,
  recordInsuranceClaimSettlement,
  getInsuranceClaimAnalytics,
  getInsuranceClaimHistory,
} from "../controllers/insuranceClaim.controller.js";
import insuranceDocumentUpload from "../middleware/insuranceDocumentUpload.middleware.js";
import { uploadInsuranceClaimDocument } from "../controllers/insuranceClaim.controller.js";
const router = express.Router();

router.use(protect);

// Patient routes
router.post("/", createInsuranceClaim);
router.get("/my", getMyInsuranceClaims);
router.get("/provider/my", getProviderInsuranceClaims);
router.get("/admin/analytics", getInsuranceClaimAnalytics);
router.get("/:claimId/history", getInsuranceClaimHistory);
router.patch("/provider/:claimId/assess", assessProviderInsuranceClaim);
router.patch("/provider/:claimId/settlement", recordInsuranceClaimSettlement);
router.patch("/:claimId/cancel", cancelInsuranceClaim);

// Admin routes
router.get("/admin/pending", getPendingInsuranceClaims);
router.patch("/:claimId/review", reviewInsuranceClaim);
router.patch("/:claimId/pay", markInsuranceClaimAsPaid);
router.post(
  "/:claimId/documents",
  insuranceDocumentUpload.single("document"),
  uploadInsuranceClaimDocument,
);
// Shared detail route
router.get("/:claimId", getInsuranceClaimById);

export default router;
