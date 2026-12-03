import mongoose from "mongoose";

const pharmacyRefundSchema = new mongoose.Schema(
  {
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyPayment",
      required: true,
      index: true,
    },

    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyOrder",
      required: true,
      index: true,
    },

    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      required: true,
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      enum: ["KES"],
      default: "KES",
      required: true,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "approved",
        "rejected",
        "processing",
        "completed",
        "failed",
        "cancelled",
      ],
      default: "pending",
      required: true,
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

    reviewNote: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    refundReference: {
      type: String,
      trim: true,
      default: "",
    },

    completedAt: {
      type: Date,
      default: null,
    },

    failedAt: {
      type: Date,
      default: null,
    },

    failureReason: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  },
);

pharmacyRefundSchema.index({
  payment: 1,
  createdAt: -1,
});

pharmacyRefundSchema.index({
  pharmacy: 1,
  status: 1,
  createdAt: -1,
});

pharmacyRefundSchema.index({
  patient: 1,
  createdAt: -1,
});

pharmacyRefundSchema.index(
  { payment: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: ["pending", "approved", "processing"],
      },
    },
    name: "unique_active_refund_per_payment",
  },
);

const PharmacyRefund = mongoose.model("PharmacyRefund", pharmacyRefundSchema);

export default PharmacyRefund;
