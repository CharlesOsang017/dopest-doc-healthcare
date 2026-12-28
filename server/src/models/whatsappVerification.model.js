import mongoose from "mongoose";

const whatsappVerificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    whatsappUserId: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    otpHash: {
      type: String,
      required: true,
      select: false,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
    attempts: {
      type: Number,
      default: 0,
    },
    verified: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

const WhatsAppVerification = mongoose.model(
  "WhatsAppVerification",
  whatsappVerificationSchema,
);

export default WhatsAppVerification;
