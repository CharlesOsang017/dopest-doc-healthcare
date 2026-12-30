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
      min: [1, "Payment amount must be greater than zero."],
      validate: {
        validator: Number.isSafeInteger,
        message: "Payment amount must be a whole-number KES value.",
      },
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
      trim: true,
      default: null,
    },

    checkoutRequestId: {
      type: String,
      trim: true,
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

pharmacyPaymentSchema.index(
  { checkoutRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      checkoutRequestId: { $type: "string" },
    },
    name: "unique_checkout_request_id",
  },
);

pharmacyPaymentSchema.index(
  { merchantRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      merchantRequestId: { $type: "string" },
    },
    name: "unique_merchant_request_id",
  },
);

pharmacyPaymentSchema.index(
  { mpesaReceiptNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      mpesaReceiptNumber: { $type: "string" },
    },
    name: "unique_mpesa_receipt_number",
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
