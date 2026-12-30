import mongoose from "mongoose";

const pharmacyMpesaCallbackSchema = new mongoose.Schema(
  {
    checkoutRequestId: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },

    merchantRequestId: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },

    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    status: {
      type: String,
      enum: ["pending", "processing", "processed", "manual_review"],
      default: "pending",
      required: true,
    },

    processingAt: {
      type: Date,
      default: null,
    },

    processedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
  },
);

pharmacyMpesaCallbackSchema.index(
  { checkoutRequestId: 1 },
  {
    unique: true,
    name: "unique_pharmacy_mpesa_callback_checkout_id",
  },
);

pharmacyMpesaCallbackSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "pharmacy_mpesa_callback_ttl",
  },
);

const PharmacyMpesaCallback =
  mongoose.models.PharmacyMpesaCallback ||
  mongoose.model("PharmacyMpesaCallback", pharmacyMpesaCallbackSchema);

export default PharmacyMpesaCallback;
