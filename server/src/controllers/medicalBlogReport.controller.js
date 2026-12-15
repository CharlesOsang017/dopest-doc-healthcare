import mongoose from "mongoose";
import MedicalBlog from "../models/medicalBlog.model.js";
import MedicalBlogReport from "../models/medicalBlogReport.model.js";
import { medicalBlogReportSchema } from "../schemas.js";

export const createMedicalBlogReport = async (req, res) => {
  try {
    const validation = medicalBlogReportSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const { blogId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(blogId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid medical blog ID.",
      });
    }

    const blog = await MedicalBlog.findOne({
      _id: blogId,
      status: "published",
      moderationStatus: "approved",
    });

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Published medical blog not found.",
      });
    }

    const existingReport = await MedicalBlogReport.findOne({
      blog: blogId,
      reporter: req.user._id,
      status: "pending",
    });

    if (existingReport) {
      return res.status(409).json({
        success: false,
        message: "You already have a pending report for this article.",
      });
    }

    const report = await MedicalBlogReport.create({
      blog: blogId,
      reporter: req.user._id,
      ...validation.data,
    });

    return res.status(201).json({
      success: true,
      message: "Medical blog reported successfully.",
      report,
    });
  } catch (error) {
    console.error("Create medical blog report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit medical blog report.",
    });
  }
};

export const getMedicalBlogReports = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view medical blog reports.",
      });
    }

    const { status = "pending", page = 1, limit = 20 } = req.query;

    const allowedStatuses = ["pending", "reviewed", "dismissed"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report status.",
      });
    }

    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(100, Math.max(1, Number(limit) || 20));

    const [reports, total] = await Promise.all([
      MedicalBlogReport.find({ status })
        .populate("blog", "title slug author")
        .populate("reporter", "name email")
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber),

      MedicalBlogReport.countDocuments({ status }),
    ]);

    return res.status(200).json({
      success: true,
      reports,
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error("Get medical blog reports error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve medical blog reports.",
    });
  }
};

export const reviewMedicalBlogReport = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can review medical blog reports.",
      });
    }

    const { reportId } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(reportId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report ID.",
      });
    }

    if (!["reviewed", "dismissed"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be reviewed or dismissed.",
      });
    }

    const report = await MedicalBlogReport.findById(reportId);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Medical blog report not found.",
      });
    }

    if (report.status !== "pending") {
      return res.status(409).json({
        success: false,
        message: "This report has already been reviewed.",
      });
    }

    report.status = status;
    report.reviewedBy = req.user._id;
    report.reviewedAt = new Date();

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Medical blog report reviewed successfully.",
      report,
    });
  } catch (error) {
    console.error("Review medical blog report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review medical blog report.",
    });
  }
};
