import mongoose from "mongoose";

const insuranceClaimSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    policy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PatientInsurancePolicy",
      required: true,
      index: true,
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InsuranceProvider",
      required: true,
      index: true,
    },
    claimNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    claimType: {
      type: String,
      enum: [
        "consultation",
        "medication",
        "laboratory",
        "hospitalization",
        "surgery",
        "emergency",
        "other",
      ],
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    serviceDate: {
      type: Date,
      required: true,
    },
    claimedAmount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    approvedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      default: "KES",
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: [
        "submitted",
        "under-review",
        "approved",
        "partially-approved",
        "rejected",
        "paid",
        "cancelled",
      ],
      default: "submitted",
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
      maxlength: 2000,
      default: "",
    },
    providerReviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    providerReviewedAt: {
      type: Date,
      default: null,
    },
    providerNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    settlementReference: {
      type: String,
      trim: true,
      default: "",
    },
    settlementAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    history: [
      {
        action: {
          type: String,
          enum: [
            "submitted",
            "provider-assessed",
            "approved",
            "partially-approved",
            "rejected",
            "settlement-recorded",
            "payment-confirmed",
            "cancelled",
            "document-uploaded",
          ],
          required: true,
        },
        performedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        previousStatus: {
          type: String,
          default: "",
        },
        newStatus: {
          type: String,
          default: "",
        },
        amount: {
          type: Number,
          default: null,
        },
        notes: {
          type: String,
          trim: true,
          maxlength: 2000,
          default: "",
        },
        reference: {
          type: String,
          trim: true,
          default: "",
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    documents: [
      {
        documentType: {
          type: String,
          enum: ["receipt", "invoice", "medical-report"],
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

insuranceClaimSchema.index({ patient: 1, createdAt: -1 });
insuranceClaimSchema.index({ provider: 1, status: 1 });
insuranceClaimSchema.index({ policy: 1, status: 1 });

const InsuranceClaim = mongoose.model("InsuranceClaim", insuranceClaimSchema);

export default InsuranceClaim;
