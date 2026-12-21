import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalStaff from "../models/hospitalStaff.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalDepartmentMember from "../models/hospitalDepartmentMember.model.js";

const createAccessError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const getHospitalProcurementAccess = async ({
  user,
  hospitalId = null,
  departmentId = null,
  permission = "canViewOrders",
}) => {
  if (!user?._id) {
    throw createAccessError(401, "Authentication is required.");
  }

  const allowedPermissions = [
    "canCreateOrders",
    "canApproveOrders",
    "canViewOrders",
    "canViewInventory",
    "canManageInventory",
  ];

  if (!allowedPermissions.includes(permission)) {
    throw createAccessError(400, "Invalid procurement permission.");
  }

  // Hospital owners have full access to their own hospital.
  if (user.role === "hospital") {
    const hospital = await HospitalProfile.findOne({
      user: user._id,
      ...(hospitalId ? { _id: hospitalId } : {}),
    }).select("_id");

    if (!hospital) {
      throw createAccessError(404, "Hospital profile not found.");
    }

    return {
      hospitalId: hospital._id,
      isHospitalOwner: true,
      departmentIds: null,
      staffId: null,
    };
  }

  // Never grant access based on an employment record alone.
  if (user.role !== "staff") {
    throw createAccessError(
      403,
      "Only authorized hospital staff can access department procurement.",
    );
  }
  const staff = await HospitalStaff.findOne({
    user: user._id,
    employmentStatus: "active",
    ...(hospitalId ? { hospital: hospitalId } : {}),
  }).select("_id hospital");

  if (!staff) {
    throw createAccessError(
      403,
      "You are not registered as active staff of this hospital.",
    );
  }

  const memberships = await HospitalDepartmentMember.find({
    hospital: staff.hospital,
    user: user._id,
    isActive: true,
    [`permissions.${permission}`]: true,
  }).select("department permissions");

  if (!memberships.length) {
    throw createAccessError(
      403,
      "You do not have the required department procurement permission.",
    );
  }

  const departmentIds = memberships.map((membership) => membership.department);

  const departmentFilter = {
    _id: { $in: departmentIds },
    hospital: staff.hospital,
    isActive: true,
    [`purchasingPermissions.${permission}`]: true,
  };

  if (departmentId) {
    departmentFilter._id = departmentId;
  }

  const departments =
    await HospitalDepartment.find(departmentFilter).select("_id");

  if (!departments.length) {
    throw createAccessError(
      403,
      "You do not have permission to access this department's procurement.",
    );
  }

  return {
    hospitalId: staff.hospital,
    isHospitalOwner: false,
    departmentIds: departments.map((department) => department._id),
    staffId: staff._id,
  };
};
