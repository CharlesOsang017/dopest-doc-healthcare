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
import insuranceDocumentUpload from "../middleware/insuranceDocumentUpload.middleware.js";
import { uploadPatientInsuranceDocument } from "../controllers/patientInsurancePolicy.controller.js";

const router = express.Router();

router.use(protect);

router.post("/", createPatientInsurancePolicy);
router.get("/my", getMyInsurancePolicies);
router.get("/admin/pending", getPendingInsurancePolicies);
router.get("/:policyId", getPatientInsurancePolicyById);
router.patch("/:policyId", updatePatientInsurancePolicy);
router.patch("/:policyId/cancel", cancelPatientInsurancePolicy);
router.patch("/:policyId/review", reviewPatientInsurancePolicy);
router.post(
  "/:policyId/documents",
  insuranceDocumentUpload.single("document"),
  uploadPatientInsuranceDocument,
);

export default router;
