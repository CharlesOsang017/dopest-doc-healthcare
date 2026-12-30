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
      min: [1, "Refund amount must be greater than zero."],
      validate: {
        validator: Number.isSafeInteger,
        message: "Refund amount must be a whole-number KES value.",
      },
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
      minlength: [1, "Refund reason is required."],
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

    reversalOriginatorConversationId: {
      type: String,
      trim: true,
      default: null,
    },

    reversalConversationId: {
      type: String,
      trim: true,
      default: null,
    },

    reversalTransactionId: {
      type: String,
      trim: true,
      default: null,
    },

    reversalRequestedAt: {
      type: Date,
      default: null,
    },

    reversalResultCode: {
      type: Number,
      default: null,
    },

    reversalResultDescription: {
      type: String,
      trim: true,
      default: "",
    },

    reversalCallbackPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    reversalTimeoutPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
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

pharmacyRefundSchema.index(
  { reversalOriginatorConversationId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      reversalOriginatorConversationId: { $type: "string" },
    },
    name: "unique_reversal_originator_conversation",
  },
);

pharmacyRefundSchema.index(
  { reversalConversationId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      reversalConversationId: { $type: "string" },
    },
    name: "unique_reversal_conversation",
  },
);

const PharmacyRefund = mongoose.model("PharmacyRefund", pharmacyRefundSchema);

export default PharmacyRefund;
