import mongoose from "mongoose";

const medicalEquipmentMaintenanceSchema = new mongoose.Schema(
  {
    maintenanceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalEquipment",
      required: true,
      index: true,
    },

    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },

    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalEquipmentOrder",
      required: true,
      index: true,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalDepartment",
      default: null,
      index: true,
    },

    maintenanceType: {
      type: String,
      enum: [
        "preventive",
        "corrective",
        "emergency-repair",
        "inspection",
        "calibration",
      ],
      required: true,
      index: true,
    },

    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
      index: true,
    },

    status: {
      type: String,
      enum: [
        "scheduled",
        "reported",
        "assigned",
        "in-progress",
        "awaiting-parts",
        "completed",
        "cancelled",
      ],
      default: "reported",
      index: true,
    },

    issueTitle: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    issueDescription: {
      type: String,
      required: true,
      trim: true,
      maxlength: 3000,
    },

    reportedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },

    scheduledDate: {
      type: Date,
      default: null,
      index: true,
    },

    assignedTechnician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalStaff",
      default: null,
      index: true,
    },

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    assignedAt: {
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

    workPerformed: {
      type: String,
      trim: true,
      default: "",
      maxlength: 5000,
    },

    partsUsed: [
      {
        partName: {
          type: String,
          required: true,
          trim: true,
          maxlength: 200,
        },

        quantity: {
          type: Number,
          required: true,
          min: 1,
        },

        unitCost: {
          type: Number,
          required: true,
          min: 0,
        },
      },
    ],

    laborCost: {
      type: Number,
      default: 0,
      min: 0,
    },

    partsCost: {
      type: Number,
      default: 0,
      min: 0,
    },

    additionalCost: {
      type: Number,
      default: 0,
      min: 0,
    },

    totalRepairCost: {
      type: Number,
      default: 0,
      min: 0,
    },

    currency: {
      type: String,
      uppercase: true,
      trim: true,
      default: "KES",
      maxlength: 3,
    },

    nextMaintenanceDate: {
      type: Date,
      default: null,
      index: true,
    },

    cancellationReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 3000,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

medicalEquipmentMaintenanceSchema.index({
  hospital: 1,
  equipment: 1,
  createdAt: -1,
});

medicalEquipmentMaintenanceSchema.index({
  hospital: 1,
  status: 1,
  scheduledDate: 1,
});

medicalEquipmentMaintenanceSchema.index({
  hospital: 1,
  department: 1,
  createdAt: -1,
});

medicalEquipmentMaintenanceSchema.index({
  assignedTechnician: 1,
  status: 1,
});

const MedicalEquipmentMaintenance = mongoose.model(
  "MedicalEquipmentMaintenance",
  medicalEquipmentMaintenanceSchema,
);

export default MedicalEquipmentMaintenance;
