import mongoose from "mongoose";
import User from "../models/user.model.js";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalDepartmentMember from "../models/hospitalDepartmentMember.model.js";
import HospitalStaff from "../models/hospitalStaff.model.js";

const isHospital = (req, res) => {
  if (req.user.role !== "hospital") {
    res.status(403).json({
      success: false,
      message: "Only hospital accounts can manage department members.",
    });
    return false;
  }

  return true;
};

const getHospital = async (userId) =>
  HospitalProfile.findOne({ user: userId }).select("_id");

const validObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const validPermissions = (permissions) => {
  if (
    !permissions ||
    typeof permissions !== "object" ||
    Array.isArray(permissions)
  ) {
    return false;
  }

  const allowed = [
    "canCreateOrders",
    "canApproveOrders",
    "canViewOrders",
    "canViewInventory",
    "canManageInventory",
    "canCreateMaintenanceRequests",
    "canViewMaintenance",
    "canManageMaintenance",
    "canAssignTechnicians",
  ];

  return Object.entries(permissions).every(
    ([key, value]) => allowed.includes(key) && typeof value === "boolean",
  );
};

const validDepartmentRole = (role) =>
  ["member", "department-head", "procurement-officer"].includes(role);

// ASSIGN A USER TO A DEPARTMENT
export const assignHospitalDepartmentMember = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { departmentId } = req.params;
    const { userId, departmentRole = "member", permissions } = req.body;

    if (!validObjectId(departmentId) || !validObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "A valid department ID and user ID are required.",
      });
    }

    if (!validDepartmentRole(departmentRole)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department role.",
      });
    }

    if (permissions !== undefined && !validPermissions(permissions)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department permissions.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const department = await HospitalDepartment.findOne({
      _id: departmentId,
      hospital: hospital._id,
      isActive: true,
    });

    if (!department) {
      return res.status(404).json({
        success: false,
        message: "Active hospital department not found.",
      });
    }

    const user = await User.findOne({
      _id: userId,
      isActive: true,
    }).select("_id name email role");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Active user account not found.",
      });
    }

    const staff = await HospitalStaff.findOne({
      hospital: hospital._id,
      user: user._id,
      employmentStatus: "active",
    });

    if (!staff) {
      return res.status(403).json({
        success: false,
        message:
          "Only users registered as active hospital staff can be assigned to departments.",
      });
    }

    const member = await HospitalDepartmentMember.create({
      hospital: hospital._id,
      department: department._id,
      user: user._id,
      departmentRole,
      permissions: {
        canCreateOrders: permissions?.canCreateOrders ?? false,
        canApproveOrders: permissions?.canApproveOrders ?? false,
        canViewOrders: permissions?.canViewOrders ?? true,
        canViewInventory: permissions?.canViewInventory ?? false,
        canManageInventory: permissions?.canManageInventory ?? false,
        canCreateMaintenanceRequests:
          permissions?.canCreateMaintenanceRequests ?? false,
        canViewMaintenance: permissions?.canViewMaintenance ?? true,
        canManageMaintenance: permissions?.canManageMaintenance ?? false,
        canAssignTechnicians: permissions?.canAssignTechnicians ?? false,
      },
      assignedBy: req.user._id,
    });

    await member.populate("user", "name email role");

    return res.status(201).json({
      success: true,
      message: "User assigned to hospital department successfully.",
      member,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This user is already assigned to this department.",
      });
    }

    console.error("Assign hospital department member error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to assign department member.",
    });
  }
};

// GET DEPARTMENT MEMBERS
export const getHospitalDepartmentMembers = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const department = await HospitalDepartment.findOne({
      _id: req.params.departmentId,
      hospital: hospital._id,
    });

    if (!department) {
      return res.status(404).json({
        success: false,
        message: "Hospital department not found.",
      });
    }

    const members = await HospitalDepartmentMember.find({
      hospital: hospital._id,
      department: department._id,
    })
      .populate("user", "name email role isActive")
      .populate("assignedBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: members.length,
      members,
    });
  } catch (error) {
    console.error("Get hospital department members error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve department members.",
    });
  }
};

// UPDATE MEMBER ROLE AND PERMISSIONS
export const updateHospitalDepartmentMember = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { departmentId, memberId } = req.params;
    const { departmentRole, permissions } = req.body;

    if (!validObjectId(departmentId) || !validObjectId(memberId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department or member ID.",
      });
    }

    if (departmentRole !== undefined && !validDepartmentRole(departmentRole)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department role.",
      });
    }

    if (permissions !== undefined && !validPermissions(permissions)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department permissions.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const updates = {};

    if (departmentRole !== undefined) {
      updates.departmentRole = departmentRole;
    }

    if (permissions !== undefined) {
      for (const [key, value] of Object.entries(permissions)) {
        updates[`permissions.${key}`] = value;
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide a department role or permissions to update.",
      });
    }

    const member = await HospitalDepartmentMember.findOneAndUpdate(
      {
        _id: memberId,
        hospital: hospital._id,
        department: departmentId,
      },
      { $set: updates },
      { new: true, runValidators: true },
    ).populate("user", "name email role");

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Department member not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Department member updated successfully.",
      member,
    });
  } catch (error) {
    console.error("Update hospital department member error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update department member.",
    });
  }
};

// ACTIVATE OR DEACTIVATE MEMBERSHIP
export const updateHospitalDepartmentMemberStatus = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { departmentId, memberId } = req.params;
    const { isActive } = req.body;

    if (!validObjectId(departmentId) || !validObjectId(memberId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department or member ID.",
      });
    }

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    if (isActive) {
      const existingMember = await HospitalDepartmentMember.findOne({
        _id: memberId,
        hospital: hospital._id,
        department: departmentId,
      }).select("user");

      const staff = existingMember
        ? await HospitalStaff.findOne({
            hospital: hospital._id,
            user: existingMember.user,
            employmentStatus: "active",
          })
        : null;

      if (!staff) {
        return res.status(403).json({
          success: false,
          message:
            "Only active hospital staff can have active department memberships.",
        });
      }
    }

    const member = await HospitalDepartmentMember.findOneAndUpdate(
      {
        _id: memberId,
        hospital: hospital._id,
        department: departmentId,
      },
      { $set: { isActive } },
      { new: true, runValidators: true },
    ).populate("user", "name email role");

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Department member not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Department membership ${isActive ? "activated" : "deactivated"} successfully.`,
      member,
    });
  } catch (error) {
    console.error("Update department member status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update department membership status.",
    });
  }
};
