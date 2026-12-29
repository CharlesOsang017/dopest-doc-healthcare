import mongoose from "mongoose";

const timeSlotSchema = new mongoose.Schema(
  {
    startTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },

    endTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },

    capacity: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },

    isAvailable: {
      type: Boolean,
      default: true,
    },
  },
  { _id: true },
);

const laboratoryAvailabilitySchema = new mongoose.Schema(
  {
    laboratory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryProfile",
      required: true,
      index: true,
    },

    dayOfWeek: {
      type: String,
      required: true,
      enum: [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ],
    },

    availabilityType: {
      type: String,
      required: true,
      enum: ["fixed-slots", "daily-sessions"],
    },

    sessionName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    timeSlots: {
      type: [timeSlotSchema],
      default: [],
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

// One fixed-slots schedule per laboratory per weekday.
// Inactive schedules are included in this constraint.
laboratoryAvailabilitySchema.index(
  {
    laboratory: 1,
    dayOfWeek: 1,
  },
  {
    unique: true,
    name: "unique_fixed_slots_per_laboratory_day",
    partialFilterExpression: {
      availabilityType: "fixed-slots",
    },
  },
);

// Multiple daily sessions are allowed, but their names
// must be unique per laboratory and weekday, ignoring case.
laboratoryAvailabilitySchema.index(
  {
    laboratory: 1,
    dayOfWeek: 1,
    sessionName: 1,
  },
  {
    unique: true,
    name: "unique_daily_session_name_per_laboratory_day",
    collation: {
      locale: "en",
      strength: 2,
    },
    partialFilterExpression: {
      availabilityType: "daily-sessions",
    },
  },
);

const LaboratoryAvailability = mongoose.model(
  "LaboratoryAvailability",
  laboratoryAvailabilitySchema,
);

export default LaboratoryAvailability;
