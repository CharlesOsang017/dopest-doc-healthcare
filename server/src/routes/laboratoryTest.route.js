import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createLaboratoryTest,
  getMyLaboratoryTests,
  getPublicLaboratoryTests,
  updateLaboratoryTest,
  updateLaboratoryTestAvailability,
} from "../controllers/laboratoryTest.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryTest);

router.get("/my", protect, getMyLaboratoryTests);
router.get("/public", getPublicLaboratoryTests);
router.patch("/:testId", protect, updateLaboratoryTest);

router.patch(
  "/:testId/availability",
  protect,
  updateLaboratoryTestAvailability,
);

export default router;
