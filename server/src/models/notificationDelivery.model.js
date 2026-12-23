import mongoose from "mongoose";

const notificationDeliverySchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    recipientEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },

    recipientPhone: {
      type: String,
      trim: true,
      default: null,
    },

    channel: {
      type: String,
      enum: ["email", "sms"],
      required: true,
      index: true,
    },

    event: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },

    subject: {
      type: String,
      trim: true,
      default: null,
    },

    message: {
      type: String,
      default: null,
    },

    status: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
      index: true,
    },

    provider: {
      type: String,
      enum: ["brevo", "africas-talking"],
      required: true,
    },

    providerMessageId: {
      type: String,
      default: null,
    },

    providerResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    errorMessage: {
      type: String,
      default: null,
    },

    sentAt: {
      type: Date,
      default: null,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  },
);

notificationDeliverySchema.index({
  channel: 1,
  status: 1,
  createdAt: -1,
});

notificationDeliverySchema.index({
  recipient: 1,
  createdAt: -1,
});

const NotificationDelivery = mongoose.model(
  "NotificationDelivery",
  notificationDeliverySchema,
);

export default NotificationDelivery;
