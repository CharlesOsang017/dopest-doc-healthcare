import express from "express";
import {
  createInsuranceProvider,
  getInsuranceProviders,
  updateInsuranceProvider,
} from "../controllers/insuranceProvider.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", getInsuranceProviders);
router.post("/", protect, createInsuranceProvider);
router.patch("/:providerId", protect, updateInsuranceProvider);

export default router;
