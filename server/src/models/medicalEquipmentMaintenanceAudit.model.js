import mongoose from "mongoose";

const medicalEquipmentMaintenanceAuditSchema = new mongoose.Schema(
  {
    maintenance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalEquipmentMaintenance",
      required: true,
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
    },

    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    action: {
      type: String,
      required: true,
      enum: [
        "maintenance-created",
        "maintenance-scheduled",
        "technician-assigned",
        "technician-reassigned",
        "maintenance-started",
        "maintenance-awaiting-parts",
        "maintenance-completed",
        "maintenance-cancelled",
        "maintenance-cost-updated",
        "maintenance-notes-updated",
      ],
      index: true,
    },

    previousStatus: {
      type: String,
      default: null,
    },

    newStatus: {
      type: String,
      default: null,
    },

    previousTechnician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalStaff",
      default: null,
    },

    newTechnician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalStaff",
      default: null,
    },

    amount: {
      type: Number,
      default: 0,
      min: 0,
    },

    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 3000,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

medicalEquipmentMaintenanceAuditSchema.index({
  maintenance: 1,
  createdAt: -1,
});

medicalEquipmentMaintenanceAuditSchema.index({
  hospital: 1,
  action: 1,
  createdAt: -1,
});

const MedicalEquipmentMaintenanceAudit = mongoose.model(
  "MedicalEquipmentMaintenanceAudit",
  medicalEquipmentMaintenanceAuditSchema,
);

export default MedicalEquipmentMaintenanceAudit;
