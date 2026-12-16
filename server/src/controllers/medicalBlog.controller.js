import mongoose from "mongoose";
import MedicalBlog from "../models/medicalBlog.model.js";
import { medicalBlogSchema } from "../schemas.js";
import { sanitizeMedicalBlogContent } from "../utils/sanitizeText.js";
import uploadToCloudinary from "../utils/uploadToCloudinary.js";
import MedicalBlogComment from "../models/medicalBlogComment.model.js";
import MedicalBlogEngagement from "../models/medicalBlogEngagement.model.js";
import MedicalBlogReport from "../models/medicalBlogReport.model.js";

const generateSlug = (title) =>
  title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const createMedicalBlog = async (req, res) => {
  try {
    if (!["doctor", "admin"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and administrators can create medical blogs.",
      });
    }

    const validation = medicalBlogSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const data = validation.data;
    const baseSlug = generateSlug(data.title);
    let slug = baseSlug;
    let counter = 1;

    while (await MedicalBlog.exists({ slug })) {
      slug = `${baseSlug}-${counter}`;
      counter += 1;
    }

    const blog = await MedicalBlog.create({
      ...data,
      content: sanitizeMedicalBlogContent(data.content),
      slug,
      author: req.user._id,
      publishedAt: data.status === "published" ? new Date() : null,
    });

    return res.status(201).json({
      success: true,
      message: "Medical blog created successfully.",
      blog,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to create medical blog.",
      error: error.message,
    });
  }
};

export const getPublishedMedicalBlogs = async (req, res) => {
  try {
    const { category, search, page = 1, limit = 10 } = req.query;

    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(50, Math.max(1, Number(limit) || 10));

    const filter = {
      status: "published",
      moderationStatus: "approved",
    };

    if (category) filter.category = category;

    if (search) {
      filter.$text = { $search: search };
    }

    const [blogs, total] = await Promise.all([
      MedicalBlog.find(filter)
        .populate("author", "name")
        .sort({ publishedAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber),
      MedicalBlog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      page: pageNumber,
      pages: Math.ceil(total / limitNumber),
      blogs,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve medical blogs.",
      error: error.message,
    });
  }
};

export const getMedicalBlogBySlug = async (req, res) => {
  try {
    const blog = await MedicalBlog.findOne({
      slug: req.params.slug,
      status: "published",
      moderationStatus: "approved",
    }).populate("author", "name");

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Medical blog not found.",
      });
    }

    await MedicalBlog.updateOne({ _id: blog._id }, { $inc: { views: 1 } });

    blog.views += 1;

    return res.status(200).json({
      success: true,
      blog,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve medical blog.",
      error: error.message,
    });
  }
};

export const getMyMedicalBlogs = async (req, res) => {
  try {
    if (!["doctor", "admin"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and administrators can access this resource.",
      });
    }

    const blogs = await MedicalBlog.find({ author: req.user._id }).sort({
      updatedAt: -1,
    });

    return res.status(200).json({
      success: true,
      count: blogs.length,
      blogs,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your medical blogs.",
      error: error.message,
    });
  }
};

export const updateMedicalBlog = async (req, res) => {
  try {
    if (!["doctor", "admin"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and administrators can update medical blogs.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.blogId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blog ID.",
      });
    }

    const validation = medicalBlogSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const blog = await MedicalBlog.findOne({
      _id: req.params.blogId,
      author: req.user._id,
    });

    if (!blog) {
      return res.status(404).json({
        success: false,
        message:
          "Medical blog not found or you are not authorized to update it.",
      });
    }

    const data = validation.data;
    const wasPublished = blog.status === "published";

    Object.assign(blog, {
      ...data,
      content: sanitizeMedicalBlogContent(data.content),
    });

    if (data.status === "published" && !wasPublished) {
      blog.publishedAt = new Date();
    }

    if (data.status !== "published") {
      blog.publishedAt = null;
    }

    await blog.save();

    return res.status(200).json({
      success: true,
      message: "Medical blog updated successfully.",
      blog,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to update medical blog.",
      error: error.message,
    });
  }
};

export const getPendingMedicalBlogs = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can access pending articles.",
      });
    }

    const blogs = await MedicalBlog.find({
      moderationStatus: "pending",
    })
      .populate("author", "name email")
      .sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: blogs.length,
      blogs,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending articles.",
      error: error.message,
    });
  }
};

export const moderateMedicalBlog = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can moderate articles.",
      });
    }

    const { status, moderationNotes = "" } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected.",
      });
    }

    if (typeof moderationNotes !== "string" || moderationNotes.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Moderation notes must not exceed 1000 characters.",
      });
    }

    const blog = await MedicalBlog.findById(req.params.blogId);

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Medical blog not found.",
      });
    }

    if (blog.moderationStatus !== "pending") {
      return res.status(400).json({
        success: false,
        message: "This article has already been moderated.",
      });
    }

    blog.moderationStatus = status;
    blog.moderatedBy = req.user._id;
    blog.moderatedAt = new Date();
    blog.moderationNotes = moderationNotes;

    if (
      status === "approved" &&
      blog.status === "published" &&
      !blog.publishedAt
    ) {
      blog.publishedAt = new Date();
    }

    await blog.save();

    return res.status(200).json({
      success: true,
      message: `Medical blog ${status} successfully.`,
      blog,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to moderate medical blog.",
      error: error.message,
    });
  }
};

export const uploadMedicalBlogImage = async (req, res) => {
  try {
    if (!["doctor", "admin"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message:
          "Only doctors and administrators can upload medical blog images.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please provide an image to upload.",
      });
    }

    const result = await uploadToCloudinary(
      req.file.buffer,
      "dopest-doc/medical-blogs",
    );

    return res.status(201).json({
      success: true,
      message: "Medical blog image uploaded successfully.",
      image: {
        url: result.secure_url,
        publicId: result.public_id,
      },
    });
  } catch (error) {
    console.error("Upload medical blog image error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to upload medical blog image.",
    });
  }
};

export const getMedicalBlogAnalytics = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view medical blog analytics.",
      });
    }

    const publishedFilter = {
      status: "published",
      moderationStatus: "approved",
    };

    const [
      totalArticles,
      totalViews,
      totalLikes,
      totalBookmarks,
      totalComments,
      pendingReports,
      mostViewedArticles,
      mostLikedArticles,
      articlesByCategory,
    ] = await Promise.all([
      MedicalBlog.countDocuments(publishedFilter),

      MedicalBlog.aggregate([
        { $match: publishedFilter },
        { $group: { _id: null, total: { $sum: "$views" } } },
      ]),

      MedicalBlogEngagement.countDocuments({ type: "like" }),

      MedicalBlogEngagement.countDocuments({ type: "bookmark" }),

      MedicalBlogComment.countDocuments({ status: "approved" }),

      MedicalBlogReport.countDocuments({ status: "pending" }),

      MedicalBlog.find(publishedFilter)
        .select("title slug category views publishedAt")
        .sort({ views: -1 })
        .limit(5),

      MedicalBlogEngagement.aggregate([
        { $match: { type: "like" } },
        { $group: { _id: "$blog", likes: { $sum: 1 } } },
        { $sort: { likes: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "medicalblogs",
            localField: "_id",
            foreignField: "_id",
            as: "article",
          },
        },
        { $unwind: "$article" },
        {
          $match: {
            "article.status": "published",
            "article.moderationStatus": "approved",
          },
        },
        {
          $project: {
            _id: "$article._id",
            title: "$article.title",
            slug: "$article.slug",
            category: "$article.category",
            likes: 1,
          },
        },
      ]),

      MedicalBlog.aggregate([
        { $match: publishedFilter },
        {
          $group: {
            _id: "$category",
            articles: { $sum: 1 },
            views: { $sum: "$views" },
          },
        },
        { $sort: { articles: -1 } },
      ]),
    ]);

    return res.status(200).json({
      success: true,
      analytics: {
        totalArticles,
        totalViews: totalViews[0]?.total || 0,
        totalLikes,
        totalBookmarks,
        totalComments,
        pendingReports,
        mostViewedArticles,
        mostLikedArticles,
        articlesByCategory,
      },
    });
  } catch (error) {
    console.error("Medical blog analytics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve medical blog analytics.",
    });
  }
};
