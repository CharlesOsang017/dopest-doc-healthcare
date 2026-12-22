import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalStaff from "../models/hospitalStaff.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalDepartmentMember from "../models/hospitalDepartmentMember.model.js";

const createAccessError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const getHospitalMaintenanceAccess = async ({
  user,
  hospitalId = null,
  departmentId = null,
  permission = "canViewMaintenance",
}) => {
  if (!user?._id) {
    throw createAccessError(401, "Authentication is required.");
  }

  const allowedPermissions = [
    "canCreateMaintenanceRequests",
    "canViewMaintenance",
    "canManageMaintenance",
    "canAssignTechnicians",
  ];

  if (!allowedPermissions.includes(permission)) {
    throw createAccessError(400, "Invalid maintenance permission.");
  }

  // Hospital owners have full maintenance access to their own hospital.
  if (user.role === "hospital") {
    const hospital = await HospitalProfile.findOne({
      user: user._id,
      ...(hospitalId ? { _id: hospitalId } : {}),
    }).select("_id");

    if (!hospital) {
      throw createAccessError(404, "Hospital profile not found.");
    }

    let departmentIds = null;

    if (departmentId) {
      const department = await HospitalDepartment.findOne({
        _id: departmentId,
        hospital: hospital._id,
        isActive: true,
      }).select("_id");

      if (!department) {
        throw createAccessError(404, "Active hospital department not found.");
      }

      departmentIds = [department._id];
    }

    return {
      hospitalId: hospital._id,
      isHospitalOwner: true,
      departmentIds,
      staffId: null,
    };
  }

  // Only registered hospital staff can use department maintenance access.
  if (user.role !== "staff") {
    throw createAccessError(
      403,
      "Only authorized hospital staff can access equipment maintenance.",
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

  // Staff must have the required permission in an active membership.
  const memberships = await HospitalDepartmentMember.find({
    hospital: staff.hospital,
    user: user._id,
    isActive: true,
    [`permissions.${permission}`]: true,
  }).select("department");

  if (!memberships.length) {
    throw createAccessError(
      403,
      "You do not have the required department maintenance permission.",
    );
  }

  const membershipDepartmentIds = memberships.map(
    (membership) => membership.department,
  );

  // The department must also grant the permission.
  // Intersect with the staff member's actual memberships.
  const departmentFilter = {
    _id: { $in: membershipDepartmentIds },
    hospital: staff.hospital,
    isActive: true,
    [`maintenancePermissions.${permission}`]: true,
  };

  if (departmentId) {
    departmentFilter._id = {
      $in: membershipDepartmentIds,
      $eq: departmentId,
    };
  }

  const departments =
    await HospitalDepartment.find(departmentFilter).select("_id");

  if (!departments.length) {
    throw createAccessError(
      403,
      "You do not have permission to access this department's equipment maintenance.",
    );
  }

  return {
    hospitalId: staff.hospital,
    isHospitalOwner: false,
    departmentIds: departments.map((department) => department._id),
    staffId: staff._id,
  };
};
