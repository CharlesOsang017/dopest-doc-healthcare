import mongoose from "mongoose";

const hospitalProcurementAuditSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProcurementOrder",
      required: true,
      index: true,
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
        "accepted",
        "rejected",
        "processing",
        "ready-for-dispatch",
        "dispatched",
        "delivered",
        "cancelled",
        "approval-requested",
        "approval-approved",
        "approval-rejected",
        "budget-reserved",
        "budget-released",
        "budget-spent",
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

    previousApprovalStatus: {
      type: String,
      default: null,
    },

    newApprovalStatus: {
      type: String,
      default: null,
    },

    budget: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProcurementBudget",
      default: null,
    },

    amount: {
      type: Number,
      default: 0,
      min: 0,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true },
);

hospitalProcurementAuditSchema.index({
  order: 1,
  createdAt: 1,
});

const HospitalProcurementAudit = mongoose.model(
  "HospitalProcurementAudit",
  hospitalProcurementAuditSchema,
);

export default HospitalProcurementAudit;
