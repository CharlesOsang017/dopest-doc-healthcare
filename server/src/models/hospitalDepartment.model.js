import mongoose from "mongoose";

const hospitalDepartmentSchema = new mongoose.Schema(
  {
    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },

    departmentName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    departmentCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    headOfDepartment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    purchasingPermissions: {
      canCreateOrders: {
        type: Boolean,
        default: false,
      },
      canApproveOrders: {
        type: Boolean,
        default: false,
      },
      canViewOrders: {
        type: Boolean,
        default: true,
      },
      canViewInventory: {
        type: Boolean,
        default: false,
      },
      canManageInventory: {
        type: Boolean,
        default: false,
      },
    },

    maintenancePermissions: {
      canCreateMaintenanceRequests: {
        type: Boolean,
        default: false,
      },
      canViewMaintenance: {
        type: Boolean,
        default: true,
      },
      canManageMaintenance: {
        type: Boolean,
        default: false,
      },
      canAssignTechnicians: {
        type: Boolean,
        default: false,
      },
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

hospitalDepartmentSchema.index(
  { hospital: 1, departmentName: 1 },
  { unique: true },
);

hospitalDepartmentSchema.index(
  { hospital: 1, departmentCode: 1 },
  { unique: true },
);

const HospitalDepartment = mongoose.model(
  "HospitalDepartment",
  hospitalDepartmentSchema,
);

export default HospitalDepartment;
