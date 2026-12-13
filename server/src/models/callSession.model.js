import mongoose from "mongoose";

const callSessionSchema = new mongoose.Schema(
  {
    appointment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
      index: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    callType: {
      type: String,
      enum: ["audio", "video"],
      required: true,
      default: "video",
    },
    status: {
      type: String,
      enum: [
        "initiated",
        "ringing",
        "accepted",
        "rejected",
        "missed",
        "ended",
        "cancelled",
      ],
      default: "initiated",
      index: true,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    answeredAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    duration: {
      type: Number,
      default: 0,
      min: 0,
    },
    endedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    endReason: {
      type: String,
      enum: [
        "completed",
        "rejected",
        "missed",
        "cancelled",
        "connection-failed",
      ],
      default: null,
    },

    quality: {
      connectionAttempts: {
        type: Number,
        default: 0,
        min: 0,
      },
      disconnections: {
        type: Number,
        default: 0,
        min: 0,
      },
      reconnections: {
        type: Number,
        default: 0,
        min: 0,
      },
      connectionQuality: {
        type: String,
        enum: ["excellent", "good", "fair", "poor", "unknown"],
        default: "unknown",
      },
      averageLatency: {
        type: Number,
        default: 0,
        min: 0,
      },
      averagePacketLoss: {
        type: Number,
        default: 0,
        min: 0,
        max: 100,
      },
      qualityIssues: [
        {
          issueType: {
            type: String,
            enum: [
              "network-disconnected",
              "network-reconnected",
              "high-latency",
              "high-packet-loss",
              "poor-audio",
              "poor-video",
              "connection-failed",
            ],
            required: true,
          },
          description: {
            type: String,
            trim: true,
            maxlength: 500,
            default: "",
          },
          reportedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
          },
          occurredAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],
    },
  },
  { timestamps: true },
);

callSessionSchema.index({ doctor: 1, createdAt: -1 });
callSessionSchema.index({ patient: 1, createdAt: -1 });
callSessionSchema.index({ appointment: 1, createdAt: -1 });

const CallSession = mongoose.model("CallSession", callSessionSchema);

export default CallSession;
