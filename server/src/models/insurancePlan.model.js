import mongoose from "mongoose";

const insurancePlanSchema = new mongoose.Schema(
  {
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InsuranceProvider",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    planType: {
      type: String,
      enum: ["individual", "family", "corporate", "senior"],
      required: true,
    },
    premiumAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    premiumFrequency: {
      type: String,
      enum: ["monthly", "quarterly", "annually"],
      required: true,
    },
    currency: {
      type: String,
      default: "KES",
      uppercase: true,
      trim: true,
    },
    coverageLimit: {
      type: Number,
      required: true,
      min: 0,
    },
    benefits: {
      type: [String],
      default: [],
    },
    exclusions: {
      type: [String],
      default: [],
    },
    waitingPeriodDays: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

insurancePlanSchema.index({ provider: 1, isActive: 1 });

const InsurancePlan = mongoose.model("InsurancePlan", insurancePlanSchema);

export default InsurancePlan;
