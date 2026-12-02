import mongoose from "mongoose";

const pharmacyPaymentSchema = new mongoose.Schema(
  {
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

    paymentMethod: {
      type: String,
      enum: [
        "mpesa",
        "card",
        "bank-transfer",
        "cash-on-delivery",
        "cash-on-pickup",
      ],
      required: true,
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

    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "successful",
        "failed",
        "cancelled",
        "refunded",
      ],
      default: "pending",
      index: true,
    },

    phoneNumber: {
      type: String,
      trim: true,
      default: "",
    },

    merchantRequestId: {
      type: String,
      default: null,
    },

    checkoutRequestId: {
      type: String,
      default: null,
    },

    mpesaReceiptNumber: {
      type: String,
      trim: true,
      default: null,
    },

    accountReference: {
      type: String,
      trim: true,
      default: "",
    },

    transactionDate: {
      type: Date,
      default: null,
    },

    resultCode: {
      type: Number,
      default: null,
    },

    resultDescription: {
      type: String,
      trim: true,
      default: "",
    },

    callbackPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    initiatedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    failedAt: {
      type: Date,
      default: null,
    },

    refundedAt: {
      type: Date,
      default: null,
    },

    refundReference: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  },
);

// One active payment per pharmacy order.
pharmacyPaymentSchema.index(
  { order: 1 },
  {
    unique: true,
    partialFilterExpression: {
      $or: [{ status: "pending" }, { status: "processing" }],
    },
    name: "unique_active_payment_per_order",
  },
);

// Prevent duplicate Safaricom checkout references.
pharmacyPaymentSchema.index(
  { checkoutRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      checkoutRequestId: { $type: "string" },
    },
  },
);

// Prevent duplicate Safaricom merchant references.
pharmacyPaymentSchema.index(
  { merchantRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      merchantRequestId: { $type: "string" },
    },
  },
);

// Prevent the same M-Pesa receipt from being recorded twice.
pharmacyPaymentSchema.index(
  { mpesaReceiptNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      mpesaReceiptNumber: { $type: "string" },
    },
  },
);

pharmacyPaymentSchema.index({
  order: 1,
  createdAt: -1,
});

const PharmacyPayment = mongoose.model(
  "PharmacyPayment",
  pharmacyPaymentSchema,
);

export default PharmacyPayment;
