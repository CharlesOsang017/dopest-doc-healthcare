import mongoose from "mongoose";

const laboratoryOrderSchema = new mongoose.Schema(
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

    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    appointment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },

    medicalRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalRecord",
      default: null,
    },

    tests: [
      {
        testName: {
          type: String,
          required: true,
          trim: true,
          maxlength: 200,
        },

        description: {
          type: String,
          trim: true,
          default: "",
          maxlength: 1000,
        },

        price: {
          type: Number,
          required: true,
          min: 0,
        },
      },
    ],

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },

    clinicalNotes: {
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
        "sample-collected",
        "processing",
        "completed",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },

    laboratoryNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    orderedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
  },
  {
    timestamps: true,
  },
);

laboratoryOrderSchema.index({
  patient: 1,
  orderedAt: -1,
});

laboratoryOrderSchema.index({
  laboratory: 1,
  orderedAt: -1,
});

laboratoryOrderSchema.index({
  doctor: 1,
  orderedAt: -1,
});

const LaboratoryOrder = mongoose.model(
  "LaboratoryOrder",
  laboratoryOrderSchema,
);

export default LaboratoryOrder;
