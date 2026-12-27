import mongoose from "mongoose";

const deliveryLocationSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyOrder",
      required: true,
      index: true,
    },

    courier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
        default: "Point",
      },

      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (coordinates) =>
            Array.isArray(coordinates) &&
            coordinates.length === 2 &&
            Number.isFinite(coordinates[0]) &&
            Number.isFinite(coordinates[1]) &&
            coordinates[0] >= -180 &&
            coordinates[0] <= 180 &&
            coordinates[1] >= -90 &&
            coordinates[1] <= 90,

          message:
            "Location coordinates must contain valid longitude and latitude.",
        },
      },
    },

    accuracy: {
      type: Number,
      min: 0,
      default: null,
    },

    heading: {
      type: Number,
      min: 0,
      max: 360,
      default: null,
    },

    speed: {
      type: Number,
      min: 0,
      default: null,
    },

    recordedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

deliveryLocationSchema.index({
  location: "2dsphere",
});

deliveryLocationSchema.index({
  order: 1,
  recordedAt: -1,
});

deliveryLocationSchema.index({
  courier: 1,
  recordedAt: -1,
});

const DeliveryLocation = mongoose.model(
  "DeliveryLocation",
  deliveryLocationSchema,
);

export default DeliveryLocation;
