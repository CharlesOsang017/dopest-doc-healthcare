import mongoose from "mongoose";

const laboratoryResultItemSchema = new mongoose.Schema(
  {
    testName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    resultValue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    unit: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },
    referenceRange: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
    interpretation: {
      type: String,
      enum: ["normal", "abnormal", "critical", "inconclusive"],
      required: true,
    },
    comments: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },
  },
  { _id: false },
);

const laboratoryResultSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryOrder",
      required: true,
      unique: true,
      index: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    laboratory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryProfile",
      required: true,
      index: true,
    },
    results: {
      type: [laboratoryResultItemSchema],
      required: true,
      validate: {
        validator: (value) => value.length > 0,
        message: "At least one laboratory result is required.",
      },
    },
    overallNotes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },
    releasedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    releasedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

laboratoryResultSchema.index({ patient: 1, releasedAt: -1 });
laboratoryResultSchema.index({ laboratory: 1, releasedAt: -1 });

const LaboratoryResult = mongoose.model(
  "LaboratoryResult",
  laboratoryResultSchema,
);

export default LaboratoryResult;
