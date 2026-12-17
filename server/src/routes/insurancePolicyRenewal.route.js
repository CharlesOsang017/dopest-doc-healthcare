import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createInsurancePolicyRenewal,
  getMyInsurancePolicyRenewals,
  getPendingInsurancePolicyRenewals,
  reviewInsurancePolicyRenewal,
} from "../controllers/insurancePolicyRenewal.controller.js";

const router = express.Router();

router.use(protect);

router.post("/:policyId", createInsurancePolicyRenewal);
router.get("/my", getMyInsurancePolicyRenewals);
router.get("/admin/pending", getPendingInsurancePolicyRenewals);
router.patch("/:renewalId/review", reviewInsurancePolicyRenewal);

export default router;
