import mongoose from "mongoose";

const medicalBlogReportSchema = new mongoose.Schema(
  {
    blog: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalBlog",
      required: true,
    },
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reason: {
      type: String,
      enum: [
        "misinformation",
        "harmful-content",
        "spam",
        "plagiarism",
        "inappropriate-content",
        "other",
      ],
      required: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "reviewed", "dismissed"],
      default: "pending",
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

medicalBlogReportSchema.index({ blog: 1, reporter: 1 });
medicalBlogReportSchema.index({ status: 1, createdAt: -1 });

const MedicalBlogReport = mongoose.model(
  "MedicalBlogReport",
  medicalBlogReportSchema,
);

export default MedicalBlogReport;
