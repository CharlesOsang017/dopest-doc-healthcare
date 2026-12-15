import mongoose from "mongoose";

const medicalBlogCommentSchema = new mongoose.Schema(
  {
    blog: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalBlog",
      required: true,
      index: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    moderatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    moderatedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

medicalBlogCommentSchema.index({
  blog: 1,
  status: 1,
  createdAt: -1,
});

const MedicalBlogComment = mongoose.model(
  "MedicalBlogComment",
  medicalBlogCommentSchema,
);

export default MedicalBlogComment;
