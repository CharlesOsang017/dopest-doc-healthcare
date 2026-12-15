import mongoose from "mongoose";

const medicalBlogEngagementSchema = new mongoose.Schema(
  {
    blog: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalBlog",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["like", "bookmark"],
      required: true,
    },
  },
  { timestamps: true },
);

medicalBlogEngagementSchema.index(
  { blog: 1, user: 1, type: 1 },
  { unique: true },
);

medicalBlogEngagementSchema.index({ user: 1, type: 1, createdAt: -1 });

const MedicalBlogEngagement = mongoose.model(
  "MedicalBlogEngagement",
  medicalBlogEngagementSchema,
);

export default MedicalBlogEngagement;
