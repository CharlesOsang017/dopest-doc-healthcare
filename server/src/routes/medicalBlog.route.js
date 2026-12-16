import express from "express";
import {
  createMedicalBlog,
  getPublishedMedicalBlogs,
  getMedicalBlogBySlug,
  getMyMedicalBlogs,
  updateMedicalBlog,
  getPendingMedicalBlogs,
  moderateMedicalBlog,
  getMedicalBlogAnalytics,
} from "../controllers/medicalBlog.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import upload from "../middleware/upload.middleware.js";
import { uploadMedicalBlogImage } from "../controllers/medicalBlog.controller.js";

const router = express.Router();

// Public routes
router.get("/", getPublishedMedicalBlogs);
router.get("/slug/:slug", getMedicalBlogBySlug);

// Protected routes
router.post("/", protect, createMedicalBlog);
router.get("/my", protect, getMyMedicalBlogs);
router.get("/admin/pending", protect, getPendingMedicalBlogs);
router.post(
  "/upload-image",
  protect,
  upload.single("image"),
  uploadMedicalBlogImage,
);
router.get("/admin/analytics", protect, getMedicalBlogAnalytics);
router.patch("/:blogId/moderate", protect, moderateMedicalBlog);
router.patch("/:blogId", protect, updateMedicalBlog);
export default router;
