import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createChemistProfile,
  getMyChemistProfile,
  getPendingChemists,
  getPublicChemists,
  updateChemistProfile,
  updateChemistVerification,
} from "../controllers/chemistProfile.controller.js";

const router = express.Router();

router.post("/", protect, createChemistProfile);
router.patch("/me", protect, updateChemistProfile);
router.get("/me", protect, getMyChemistProfile);
router.get("/admin/pending", protect, getPendingChemists);
router.get("/public", getPublicChemists);
router.patch(
  "/admin/:chemistId/verification",
  protect,
  updateChemistVerification,
);
export default router;
