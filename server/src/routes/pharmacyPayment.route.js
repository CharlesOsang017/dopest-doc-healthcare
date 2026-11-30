import express from "express";
import {
  handleMpesaCallback,
  initiatePharmacyPayment,
} from "../controllers/pharmacyPayment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();
router.post("/mpesa/callback", handleMpesaCallback);
router.post("/initiate", protect, initiatePharmacyPayment);

export default router;
