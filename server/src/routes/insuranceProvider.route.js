import express from "express";
import {
  assignInsuranceProviderAccount,
  createInsuranceProvider,
  getInsuranceProviders,
  updateInsuranceProvider,
} from "../controllers/insuranceProvider.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", getInsuranceProviders);
router.post("/", protect, createInsuranceProvider);
router.patch("/:providerId", protect, updateInsuranceProvider);
router.patch(
  "/:providerId/assign-account",
  protect,
  assignInsuranceProviderAccount,
);

export default router;
