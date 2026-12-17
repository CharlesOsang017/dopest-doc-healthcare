import express from "express";
import {
  cancelPatientInsurancePolicy,
  createPatientInsurancePolicy,
  getMyInsurancePolicies,
  getPatientInsurancePolicyById,
  getPendingInsurancePolicies,
  reviewPatientInsurancePolicy,
  updatePatientInsurancePolicy,
} from "../controllers/patientInsurancePolicy.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createPatientInsurancePolicy);
router.get("/my", getMyInsurancePolicies);
router.get("/:policyId", getPatientInsurancePolicyById);
router.patch("/:policyId", updatePatientInsurancePolicy);
router.patch("/:policyId/cancel", cancelPatientInsurancePolicy);
router.patch("/:policyId/review", reviewPatientInsurancePolicy);
router.get("/admin/pending", getPendingInsurancePolicies);

export default router;
