import mongoose from "mongoose";

const homeCareBookingSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HomeCareService",
      required: true,
      index: true,
    },
    appointmentDate: {
      type: Date,
      required: true,
      index: true,
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    city: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    county: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    patientNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "accepted",
        "rejected",
        "in-progress",
        "completed",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },
    providerNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

homeCareBookingSchema.index({ patient: 1, createdAt: -1 });
homeCareBookingSchema.index({ provider: 1, status: 1, createdAt: -1 });

const HomeCareBooking = mongoose.model(
  "HomeCareBooking",
  homeCareBookingSchema,
);

export default HomeCareBooking;
