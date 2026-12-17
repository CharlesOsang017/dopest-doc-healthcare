import mongoose from "mongoose";

const patientInsurancePolicySchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InsuranceProvider",
      required: true,
    },
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InsurancePlan",
      required: true,
    },
    policyNumber: {
      type: String,
      required: true,
      trim: true,
    },
    principalMemberName: {
      type: String,
      required: true,
      trim: true,
    },
    principalMemberNumber: {
      type: String,
      trim: true,
      default: "",
    },
    relationshipToPrincipal: {
      type: String,
      enum: ["self", "spouse", "child", "dependent", "other"],
      default: "self",
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "active", "rejected", "expired", "cancelled"],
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
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    documents: [
      {
        documentType: {
          type: String,
          enum: ["policy-card", "certificate"],
          required: true,
        },
        url: {
          type: String,
          required: true,
        },
        publicId: {
          type: String,
          required: true,
        },
        format: {
          type: String,
          default: "",
        },
        uploadedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  { timestamps: true },
);

patientInsurancePolicySchema.index(
  { patient: 1, policyNumber: 1 },
  { unique: true },
);

patientInsurancePolicySchema.index({
  patient: 1,
  status: 1,
  endDate: 1,
});

const PatientInsurancePolicy = mongoose.model(
  "PatientInsurancePolicy",
  patientInsurancePolicySchema,
);

export default PatientInsurancePolicy;
