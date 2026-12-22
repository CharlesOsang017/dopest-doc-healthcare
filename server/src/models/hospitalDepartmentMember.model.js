import mongoose from "mongoose";

const hospitalDepartmentMemberSchema = new mongoose.Schema(
  {
    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalDepartment",
      required: true,
      index: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    departmentRole: {
      type: String,
      enum: ["member", "department-head", "procurement-officer"],
      default: "member",
    },

    permissions: {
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

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

hospitalDepartmentMemberSchema.index(
  { hospital: 1, department: 1, user: 1 },
  { unique: true },
);

hospitalDepartmentMemberSchema.index({
  hospital: 1,
  user: 1,
  isActive: 1,
});

const HospitalDepartmentMember = mongoose.model(
  "HospitalDepartmentMember",
  hospitalDepartmentMemberSchema,
);

export default HospitalDepartmentMember;
