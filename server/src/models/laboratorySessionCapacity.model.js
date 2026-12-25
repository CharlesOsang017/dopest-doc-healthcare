import mongoose from "mongoose";

const laboratorySessionCapacitySchema = new mongoose.Schema(
  {
    availability: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryAvailability",
      required: true,
      index: true,
    },
    timeSlot: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    appointmentDate: {
      type: Date,
      required: true,
      index: true,
    },
    bookedCount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true },
);

laboratorySessionCapacitySchema.index(
  {
    availability: 1,
    timeSlot: 1,
    appointmentDate: 1,
  },
  { unique: true },
);

const LaboratorySessionCapacity = mongoose.model(
  "LaboratorySessionCapacity",
  laboratorySessionCapacitySchema,
);

export default LaboratorySessionCapacity;
