import mongoose from "mongoose";

const medicalEquipmentOrderAuditSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalEquipmentOrder",
      required: true,
      index: true,
    },

    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SupplierProfile",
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
      required: true,
      enum: [
        "order-created",
        "order-accepted",
        "order-rejected",
        "order-processing",
        "order-ready-for-dispatch",
        "order-dispatched",
        "order-delivered",
        "order-cancelled",
        "approval-approved",
        "approval-rejected",
        "budget-reserved",
        "budget-released",
        "budget-spent",
      ],
      index: true,
    },

    previousStatus: {
      type: String,
      default: null,
    },

    newStatus: {
      type: String,
      default: null,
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
      default: "",
      maxlength: 2000,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

medicalEquipmentOrderAuditSchema.index({
  order: 1,
  createdAt: -1,
});

medicalEquipmentOrderAuditSchema.index({
  hospital: 1,
  action: 1,
  createdAt: -1,
});

const MedicalEquipmentOrderAudit = mongoose.model(
  "MedicalEquipmentOrderAudit",
  medicalEquipmentOrderAuditSchema,
);

export default MedicalEquipmentOrderAudit;
