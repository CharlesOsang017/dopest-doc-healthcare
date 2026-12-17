import mongoose from "mongoose";

const InsurancePolicyRenewalSchema = new mongoose.Schema(
  {
    policy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PatientInsurancePolicy",
      required: true,
      index: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    requestedStartDate: {
      type: Date,
      required: true,
    },
    requestedEndDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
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
    reviewNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  {
    timestamps: true,
  },
);

InsurancePolicyRenewalSchema.index(
  { policy: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "pending" },
  },
);

const InsurancePolicyRenewal = mongoose.model(
  "InsurancePolicyRenewal",
  InsurancePolicyRenewalSchema,
);

export default InsurancePolicyRenewal;
