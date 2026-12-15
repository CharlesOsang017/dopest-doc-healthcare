import MedicalBlog from "../models/medicalBlog.model.js";
import MedicalBlogEngagement from "../models/medicalBlogEngagement.model.js";

const toggleEngagement = async (req, res, type) => {
  try {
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

    const existing = await MedicalBlogEngagement.findOne({
      blog: blog._id,
      user: req.user._id,
      type,
    });

    let active;

    if (existing) {
      await MedicalBlogEngagement.deleteOne({ _id: existing._id });
      active = false;
    } else {
      await MedicalBlogEngagement.create({
        blog: blog._id,
        user: req.user._id,
        type,
      });
      active = true;
    }

    const count = await MedicalBlogEngagement.countDocuments({
      blog: blog._id,
      type,
    });

    return res.status(200).json({
      success: true,
      message: active
        ? `${type} added successfully.`
        : `${type} removed successfully.`,
      active,
      count,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This interaction already exists. Please try again.",
      });
    }

    return res.status(500).json({
      success: false,
      message: `Failed to update ${type}.`,
      error: error.message,
    });
  }
};

export const toggleMedicalBlogLike = async (req, res) => {
  return toggleEngagement(req, res, "like");
};

export const toggleMedicalBlogBookmark = async (req, res) => {
  return toggleEngagement(req, res, "bookmark");
};

export const getMedicalBlogEngagementStats = async (req, res) => {
  try {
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

    const [likes, bookmarks, userLike, userBookmark] = await Promise.all([
      MedicalBlogEngagement.countDocuments({
        blog: blog._id,
        type: "like",
      }),
      MedicalBlogEngagement.countDocuments({
        blog: blog._id,
        type: "bookmark",
      }),
      MedicalBlogEngagement.exists({
        blog: blog._id,
        user: req.user._id,
        type: "like",
      }),
      MedicalBlogEngagement.exists({
        blog: blog._id,
        user: req.user._id,
        type: "bookmark",
      }),
    ]);

    return res.status(200).json({
      success: true,
      likes,
      bookmarks,
      likedByCurrentUser: Boolean(userLike),
      bookmarkedByCurrentUser: Boolean(userBookmark),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve engagement statistics.",
      error: error.message,
    });
  }
};
