import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    type: {
      type: String,
      enum: [
        "new-message",
        "incoming-call",
        "missed-call",
        "emergency-request",
        "emergency-update",
        "home-care-update",
        "insurance-policy-update",
        "insurance-claim-update",
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    relatedConversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    relatedMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    relatedCall: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CallSession",
      default: null,
    },
    relatedEmergencyRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EmergencyRequest",
      default: null,
    },
    relatedHomeCareBooking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HomeCareBooking",
      default: null,
    },
    relatedInsurancePolicy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PatientInsurancePolicy",
      default: null,
    },
    relatedInsuranceClaim: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InsuranceClaim",
      default: null,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
