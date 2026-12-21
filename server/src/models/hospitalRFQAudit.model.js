import mongoose from "mongoose";

const hospitalRFQAuditSchema = new mongoose.Schema(
  {
    rfq: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalRequestForQuotation",
      required: true,
      index: true,
    },

    quotation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalSupplierQuotation",
      default: null,
    },

    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    action: {
      type: String,
      enum: [
        "created",
        "published",
        "closed",
        "cancelled",
        "quotation-submitted",
        "quotation-shortlisted",
        "quotation-awarded",
        "quotation-rejected",
      ],
      required: true,
    },

    previousStatus: {
      type: String,
      default: null,
    },

    newStatus: {
      type: String,
      required: true,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
  },
  { timestamps: true },
);

hospitalRFQAuditSchema.index({
  rfq: 1,
  createdAt: 1,
});

hospitalRFQAuditSchema.index({
  performedBy: 1,
  createdAt: -1,
});

const HospitalRFQAudit = mongoose.model(
  "HospitalRFQAudit",
  hospitalRFQAuditSchema,
);

export default HospitalRFQAudit;
