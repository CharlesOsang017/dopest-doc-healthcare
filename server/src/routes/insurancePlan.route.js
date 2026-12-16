import express from "express";
import {
  createInsurancePlan,
  getInsurancePlans,
  updateInsurancePlan,
} from "../controllers/insurancePlan.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", getInsurancePlans);
router.post("/", protect, createInsurancePlan);
router.patch("/:planId", protect, updateInsurancePlan);

export default router;
