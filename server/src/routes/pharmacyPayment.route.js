import express from "express";
import {
  handleMpesaCallback,
  initiatePharmacyPayment,
  reconcilePharmacyPayment,
  getPatientPharmacyPayments,
  getPatientPharmacyPayment,
  getPharmacyReceivedPayments,
  getPharmacyPaymentStatistics,
  createPatientPharmacyRefund,
  getPharmacyRefundRequests,
  reviewPharmacyRefundRequest,
  processPharmacyRefund,
  completePharmacyRefund,
  handleMpesaReversalResult,
  handleMpesaReversalTimeout,
} from "../controllers/pharmacyPayment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// M-Pesa callback
router.post("/mpesa/callback", handleMpesaCallback);

// Patient payment actions
router.post("/initiate", protect, initiatePharmacyPayment);
router.get("/my-payments", protect, getPatientPharmacyPayments);
router.get("/statistics", protect, getPharmacyPaymentStatistics);
router.post("/refunds", protect, createPatientPharmacyRefund);
router.get("/refunds/received", protect, getPharmacyRefundRequests);
router.post("/mpesa/reversal/result", handleMpesaReversalResult);
router.post("/mpesa/reversal/timeout", handleMpesaReversalTimeout);
// router.patch("/refunds/:refundId/complete", protect, completePharmacyRefund);
router.patch("/refunds/:refundId/review", protect, reviewPharmacyRefundRequest);
router.get("/my-payments/:paymentId", protect, getPatientPharmacyPayment);
router.post("/:paymentId/reconcile", protect, reconcilePharmacyPayment);
router.patch("/refunds/:refundId/process", protect, processPharmacyRefund);
// Pharmacy payment history
router.get("/received", protect, getPharmacyReceivedPayments);

export default router;
