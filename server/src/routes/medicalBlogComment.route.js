import express from "express";
import {
  createMedicalBlogComment,
  getApprovedMedicalBlogComments,
  moderateMedicalBlogComment,
} from "../controllers/medicalBlogComment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public: approved comments for a published article
router.get("/:blogId", getApprovedMedicalBlogComments);

// Authenticated: submit a comment for moderation
router.post("/:blogId", protect, createMedicalBlogComment);
router.patch("/:commentId/moderate", protect, moderateMedicalBlogComment);

export default router;
