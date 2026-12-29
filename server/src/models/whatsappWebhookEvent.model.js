import mongoose from "mongoose";

const whatsappWebhookEventSchema = new mongoose.Schema(
  {
    messageId: {
      type: String,
      required: true,
      trim: true,
    },

    whatsappUserId: {
      type: String,
      required: true,
      trim: true,
    },

    messageType: {
      type: String,
      required: true,
      trim: true,
    },

    processedAt: {
      type: Date,
      default: Date.now,
    },

    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
  },
);

whatsappWebhookEventSchema.index(
  { messageId: 1 },
  {
    unique: true,
    name: "unique_whatsapp_webhook_message",
  },
);

whatsappWebhookEventSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "whatsapp_webhook_event_ttl",
  },
);

const WhatsAppWebhookEvent =
  mongoose.models.WhatsAppWebhookEvent ||
  mongoose.model("WhatsAppWebhookEvent", whatsappWebhookEventSchema);

export default WhatsAppWebhookEvent;
