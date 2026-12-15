import express from "express";
import {
  toggleMedicalBlogLike,
  toggleMedicalBlogBookmark,
  getMedicalBlogEngagementStats,
} from "../controllers/medicalBlogEngagement.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/:blogId", getMedicalBlogEngagementStats);
router.post("/:blogId/like", toggleMedicalBlogLike);
router.post("/:blogId/bookmark", toggleMedicalBlogBookmark);

export default router;
