import mongoose from "mongoose";

const emergencyRequestSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    assignedDoctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    providerResponses: [
      {
        doctor: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        response: {
          type: String,
          enum: ["accepted", "rejected"],
          required: true,
        },
        message: {
          type: String,
          trim: true,
          maxlength: 1000,
          default: "",
        },
        respondedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    notifiedDoctors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    emergencyType: {
      type: String,
      enum: [
        "medical",
        "accident",
        "injury",
        "breathing-difficulty",
        "cardiac",
        "other",
      ],
      required: true,
    },

    severity: {
      type: String,
      enum: ["low", "moderate", "high", "critical"],
      required: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    symptoms: {
      type: [String],
      default: [],
    },

    location: {
      address: {
        type: String,
        trim: true,
        required: true,
        maxlength: 500,
      },
      city: {
        type: String,
        trim: true,
        default: "",
      },
      county: {
        type: String,
        trim: true,
        default: "",
      },
      country: {
        type: String,
        trim: true,
        default: "Kenya",
      },
      coordinates: {
        latitude: {
          type: Number,
          min: -90,
          max: 90,
          default: null,
        },
        longitude: {
          type: Number,
          min: -180,
          max: 180,
          default: null,
        },
      },
    },

    emergencyContact: {
      name: {
        type: String,
        trim: true,
        default: "",
      },
      phone: {
        type: String,
        trim: true,
        default: "",
      },
      relationship: {
        type: String,
        trim: true,
        default: "",
      },
    },

    status: {
      type: String,
      enum: [
        "pending",
        "assigned",
        "accepted",
        "rejected",
        "in-progress",
        "resolved",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },

    responseMessage: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    respondedAt: {
      type: Date,
      default: null,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

emergencyRequestSchema.index({ patient: 1, createdAt: -1 });
emergencyRequestSchema.index({ assignedDoctor: 1, status: 1, createdAt: -1 });
emergencyRequestSchema.index({ status: 1, severity: -1, createdAt: -1 });

const EmergencyRequest = mongoose.model(
  "EmergencyRequest",
  emergencyRequestSchema,
);

export default EmergencyRequest;
