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
