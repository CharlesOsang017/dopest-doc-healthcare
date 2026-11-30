import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createChemistProfile,
  getMyChemistProfile,
  updateChemistProfile,
} from "../controllers/chemistProfile.controller.js";

const router = express.Router();

router.post("/", protect, createChemistProfile);
router.patch("/me", protect, updateChemistProfile);
router.get("/me", protect, getMyChemistProfile);

export default router;
