import express from "express";
import {
  createMedicalBlog,
  getPublishedMedicalBlogs,
  getMedicalBlogBySlug,
  getMyMedicalBlogs,
  updateMedicalBlog,
} from "../controllers/medicalBlog.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public routes
router.get("/", getPublishedMedicalBlogs);
router.get("/slug/:slug", getMedicalBlogBySlug);

// Protected routes
router.post("/", protect, createMedicalBlog);
router.get("/my", protect, getMyMedicalBlogs);
router.patch("/:blogId", protect, updateMedicalBlog);

export default router;
