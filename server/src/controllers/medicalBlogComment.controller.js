import mongoose from "mongoose";
import MedicalBlog from "../models/medicalBlog.model.js";
import MedicalBlogComment from "../models/medicalBlogComment.model.js";
import { medicalBlogCommentSchema } from "../schemas.js";

export const createMedicalBlogComment = async (req, res) => {
  try {
    const validation = medicalBlogCommentSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const blog = await MedicalBlog.findOne({
      _id: req.params.blogId,
      status: "published",
    });

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Published medical blog not found.",
      });
    }

    const comment = await MedicalBlogComment.create({
      blog: blog._id,
      author: req.user._id,
      content: validation.data.content,
    });

    return res.status(201).json({
      success: true,
      message: "Comment submitted and is awaiting moderation.",
      comment,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to submit comment.",
      error: error.message,
    });
  }
};

export const getApprovedMedicalBlogComments = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.blogId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blog ID.",
      });
    }

    const blog = await MedicalBlog.findOne({
      _id: req.params.blogId,
      status: "published",
    });

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Published medical blog not found.",
      });
    }

    const comments = await MedicalBlogComment.find({
      blog: blog._id,
      status: "approved",
    })
      .populate("author", "name")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: comments.length,
      comments,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve comments.",
      error: error.message,
    });
  }
};

export const moderateMedicalBlogComment = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can moderate comments.",
      });
    }

    const { status } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected.",
      });
    }

    const comment = await MedicalBlogComment.findByIdAndUpdate(
      req.params.commentId,
      {
        status,
        moderatedBy: req.user._id,
        moderatedAt: new Date(),
      },
      { new: true, runValidators: true },
    ).populate("author", "name");

    if (!comment) {
      return res.status(404).json({
        success: false,
        message: "Comment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Comment ${status} successfully.`,
      comment,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to moderate comment.",
      error: error.message,
    });
  }
};
