import mongoose from "mongoose";

const laboratorySessionBookingSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    laboratory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryProfile",
      required: true,
      index: true,
    },

    test: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryTest",
      required: true,
    },

    availability: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryAvailability",
      required: true,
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

    startTime: {
      type: String,
      required: true,
    },

    endTime: {
      type: String,
      required: true,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    doctorRecommendation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    patientNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    laboratoryNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected", "cancelled", "completed"],
      default: "pending",
      index: true,
    },

    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    confirmedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

laboratorySessionBookingSchema.index({
  patient: 1,
  appointmentDate: -1,
});

laboratorySessionBookingSchema.index({
  laboratory: 1,
  appointmentDate: 1,
  status: 1,
});

const LaboratorySessionBooking = mongoose.model(
  "LaboratorySessionBooking",
  laboratorySessionBookingSchema,
);

export default LaboratorySessionBooking;
