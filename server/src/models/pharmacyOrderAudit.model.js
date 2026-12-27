import mongoose from "mongoose";

const pharmacyOrderAuditSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyOrder",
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
        "ready-for-pickup",
        "out-for-delivery",
        "delivered",
        "cancelled",
        "courier-assigned",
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

pharmacyOrderAuditSchema.index({
  order: 1,
  createdAt: 1,
});

const PharmacyOrderAudit = mongoose.model(
  "PharmacyOrderAudit",
  pharmacyOrderAuditSchema,
);

export default PharmacyOrderAudit;
