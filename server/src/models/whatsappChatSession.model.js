import mongoose from "mongoose";

const whatsappChatSessionSchema = new mongoose.Schema(
  {
    whatsappUserId: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },

    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    state: {
      type: String,
      enum: [
        "idle",
        "awaiting_prescription",
        "awaiting_medicine",
        "awaiting_pharmacy_medicine",
        "awaiting_quantity",
        "awaiting_fulfillment",
        "awaiting_delivery_address",
        "awaiting_payment",
        "awaiting_order_confirmation",
        "placing_order",
      ],
      default: "idle",
    },

    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  { timestamps: true },
);

const WhatsAppChatSession = mongoose.model(
  "WhatsAppChatSession",
  whatsappChatSessionSchema,
);

export default WhatsAppChatSession;
