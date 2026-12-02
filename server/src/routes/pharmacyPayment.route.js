import express from "express";
import {
  handleMpesaCallback,
  initiatePharmacyPayment,
  reconcilePharmacyPayment,
  getPatientPharmacyPayments,
  getPatientPharmacyPayment,
  getPharmacyReceivedPayments,
  getPharmacyPaymentStatistics,
} from "../controllers/pharmacyPayment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// M-Pesa callback
router.post("/mpesa/callback", handleMpesaCallback);

// Patient payment actions
router.post("/initiate", protect, initiatePharmacyPayment);
router.get("/my-payments", protect, getPatientPharmacyPayments);
router.get("/statistics", protect, getPharmacyPaymentStatistics);
router.get("/my-payments/:paymentId", protect, getPatientPharmacyPayment);
router.post("/:paymentId/reconcile", protect, reconcilePharmacyPayment);

// Pharmacy payment history
router.get("/received", protect, getPharmacyReceivedPayments);

export default router;
