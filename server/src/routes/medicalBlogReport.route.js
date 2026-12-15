import express from "express";
import {
  createMedicalBlogReport,
  getMedicalBlogReports,
  reviewMedicalBlogReport,
} from "../controllers/medicalBlogReport.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/:blogId", protect, createMedicalBlogReport);

router.get("/admin", protect, getMedicalBlogReports);

router.patch("/:reportId/review", protect, reviewMedicalBlogReport);

export default router;
