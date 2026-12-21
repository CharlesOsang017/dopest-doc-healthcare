import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createHospitalRFQRequest,
  getMyHospitalRFQs,
  getHospitalRFQDetails,
  getHospitalRFQAuditHistory,
  publishHospitalRFQRequest,
  getAvailableHospitalRFQs,
  submitHospitalQuotationRequest,
  compareHospitalRFQQuotations,
  awardHospitalRFQQuotationRequest,
} from "../controllers/hospitalRFQ.controller.js";

const router = express.Router();

router.use(protect);

router.post("/", createHospitalRFQRequest);
router.get("/my", getMyHospitalRFQs);
router.get("/available", getAvailableHospitalRFQs);
router.get("/:rfqId/quotations", compareHospitalRFQQuotations);
router.patch(
  "/:rfqId/quotations/:quotationId/award",
  awardHospitalRFQQuotationRequest,
);
router.patch("/:rfqId/publish", publishHospitalRFQRequest);
router.post("/:rfqId/quotations", submitHospitalQuotationRequest);
router.get("/:rfqId/audit", getHospitalRFQAuditHistory);
router.get("/:rfqId", getHospitalRFQDetails);

export default router;
