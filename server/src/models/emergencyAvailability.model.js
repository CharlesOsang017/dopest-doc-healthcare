import mongoose from "mongoose";

const emergencyAvailabilitySchema = new mongoose.Schema(
  {
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    isAvailable: {
      type: Boolean,
      default: false,
      index: true,
    },

    serviceRadiusKm: {
      type: Number,
      default: 20,
      min: 1,
      max: 500,
    },

    location: {
      address: {
        type: String,
        trim: true,
        default: "",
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

    lastActivatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

emergencyAvailabilitySchema.index({ isAvailable: 1, updatedAt: -1 });

const EmergencyAvailability = mongoose.model(
  "EmergencyAvailability",
  emergencyAvailabilitySchema,
);

export default EmergencyAvailability;
