import mongoose from "mongoose";

const amendedResultItemSchema = new mongoose.Schema(
  {
    testName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    previousValue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    correctedValue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    previousInterpretation: {
      type: String,
      enum: ["normal", "abnormal", "critical", "inconclusive"],
      required: true,
    },
    correctedInterpretation: {
      type: String,
      enum: ["normal", "abnormal", "critical", "inconclusive"],
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
  },
  { _id: false },
);

const laboratoryResultAmendmentSchema = new mongoose.Schema(
  {
    laboratoryResult: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryResult",
      required: true,
      index: true,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryOrder",
      required: true,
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
    amendedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    amendments: {
      type: [amendedResultItemSchema],
      required: true,
      validate: {
        validator: (value) => value.length > 0,
        message: "At least one amendment is required.",
      },
    },
    overallReason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
  },
  { timestamps: true },
);

laboratoryResultAmendmentSchema.index({
  laboratoryResult: 1,
  createdAt: -1,
});

const LaboratoryResultAmendment = mongoose.model(
  "LaboratoryResultAmendment",
  laboratoryResultAmendmentSchema,
);

export default LaboratoryResultAmendment;
