import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createLaboratoryProfile,
  getMyLaboratoryProfile,
  getPendingLaboratories,
  getPublicLaboratories,
  updateLaboratoryProfile,
  updateLaboratoryVerification,
} from "../controllers/laboratoryProfile.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryProfile);
router.get("/me", protect, getMyLaboratoryProfile);
router.patch("/me", protect, updateLaboratoryProfile);
router.get("/admin/pending", protect, getPendingLaboratories);
router.get("/public", getPublicLaboratories);
router.patch(
  "/admin/:laboratoryId/verification",
  protect,
  updateLaboratoryVerification,
);
export default router;
