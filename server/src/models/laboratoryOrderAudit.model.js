import mongoose from "mongoose";

const laboratoryOrderAuditSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryOrder",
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
        "sample-collected",
        "processing",
        "completed",
        "cancelled",
        "result-submitted",
        "result-amended",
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
  {
    timestamps: true,
  },
);

laboratoryOrderAuditSchema.index({
  order: 1,
  createdAt: 1,
});

const LaboratoryOrderAudit = mongoose.model(
  "LaboratoryOrderAudit",
  laboratoryOrderAuditSchema,
);

export default LaboratoryOrderAudit;
