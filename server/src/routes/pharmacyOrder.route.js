import express from "express";
import {
  createPharmacyOrder,
  getMyPharmacyOrders,
} from "../controllers/pharmacyOrder.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/", protect, createPharmacyOrder);
router.get("/my", protect, getMyPharmacyOrders);
export default router;
