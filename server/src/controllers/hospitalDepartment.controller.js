import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";

const purchasingPermissionKeys = [
  "canCreateOrders",
  "canApproveOrders",
  "canViewOrders",
  "canViewInventory",
  "canManageInventory",
];

const maintenancePermissionKeys = [
  "canCreateMaintenanceRequests",
  "canViewMaintenance",
  "canManageMaintenance",
  "canAssignTechnicians",
];

const isHospital = (req, res) => {
  if (req.user.role !== "hospital") {
    res.status(403).json({
      success: false,
      message: "Only hospital accounts can access this resource.",
    });

    return false;
  }

  return true;
};

const getHospital = async (userId) => {
  return HospitalProfile.findOne({ user: userId }).select("_id hospitalName");
};

const handleDuplicateError = (error, res) => {
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0];

    return res.status(409).json({
      success: false,
      message:
        field === "departmentCode"
          ? "This department code already exists in your hospital."
          : "A department with this name already exists in your hospital.",
    });
  }

  return null;
};

// Validate permission objects.
const validatePermissions = (permissions, allowedKeys) => {
  if (
    permissions === null ||
    typeof permissions !== "object" ||
    Array.isArray(permissions)
  ) {
    return {
      valid: false,
      message: "Permissions must be provided as an object.",
    };
  }

  for (const [key, value] of Object.entries(permissions)) {
    if (!allowedKeys.includes(key)) {
      return {
        valid: false,
        message: `Invalid permission: ${key}.`,
      };
    }

    if (typeof value !== "boolean") {
      return {
        valid: false,
        message: `${key} must be true or false.`,
      };
    }
  }

  return {
    valid: true,
  };
};

// CREATE DEPARTMENT
export const createHospitalDepartment = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const {
      departmentName,
      departmentCode,
      description,
      headOfDepartment,
      purchasingPermissions = {},
      maintenancePermissions = {},
    } = req.body;

    if (
      !departmentName ||
      !departmentCode ||
      typeof departmentName !== "string" ||
      typeof departmentCode !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Department name and department code are required.",
      });
    }

    const purchasingValidation = validatePermissions(
      purchasingPermissions,
      purchasingPermissionKeys,
    );

    if (!purchasingValidation.valid) {
      return res.status(400).json({
        success: false,
        message: purchasingValidation.message,
      });
    }

    const maintenanceValidation = validatePermissions(
      maintenancePermissions,
      maintenancePermissionKeys,
    );

    if (!maintenanceValidation.valid) {
      return res.status(400).json({
        success: false,
        message: maintenanceValidation.message,
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const department = await HospitalDepartment.create({
      hospital: hospital._id,
      departmentName,
      departmentCode,
      description: description || "",
      headOfDepartment: headOfDepartment || null,

      purchasingPermissions: {
        canCreateOrders: purchasingPermissions.canCreateOrders ?? false,
        canApproveOrders: purchasingPermissions.canApproveOrders ?? false,
        canViewOrders: purchasingPermissions.canViewOrders ?? true,
        canViewInventory: purchasingPermissions.canViewInventory ?? false,
        canManageInventory: purchasingPermissions.canManageInventory ?? false,
      },

      maintenancePermissions: {
        canCreateMaintenanceRequests:
          maintenancePermissions.canCreateMaintenanceRequests ?? false,
        canViewMaintenance: maintenancePermissions.canViewMaintenance ?? true,
        canManageMaintenance:
          maintenancePermissions.canManageMaintenance ?? false,
        canAssignTechnicians:
          maintenancePermissions.canAssignTechnicians ?? false,
      },

      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Hospital department created successfully.",
      department,
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateError(error, res);

    if (duplicateResponse) return duplicateResponse;

    console.error("Create hospital department error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create hospital department.",
    });
  }
};

// GET ALL DEPARTMENTS
export const getHospitalDepartments = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const departments = await HospitalDepartment.find({
      hospital: hospital._id,
    })
      .populate("headOfDepartment", "firstName lastName email role")
      .sort({ departmentName: 1 });

    return res.status(200).json({
      success: true,
      count: departments.length,
      departments,
    });
  } catch (error) {
    console.error("Get hospital departments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve hospital departments.",
    });
  }
};

// GET DEPARTMENT DETAILS
export const getHospitalDepartmentDetails = async (req, res) => {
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
    }).populate("headOfDepartment", "firstName lastName email role");

    if (!department) {
      return res.status(404).json({
        success: false,
        message: "Hospital department not found.",
      });
    }

    return res.status(200).json({
      success: true,
      department,
    });
  } catch (error) {
    console.error("Get hospital department details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve department details.",
    });
  }
};

// UPDATE DEPARTMENT
export const updateHospitalDepartment = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const allowedFields = [
      "departmentName",
      "departmentCode",
      "description",
      "headOfDepartment",
      "isActive",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    // Validate and update purchasing permissions individually.
    if (req.body.purchasingPermissions !== undefined) {
      const validation = validatePermissions(
        req.body.purchasingPermissions,
        purchasingPermissionKeys,
      );

      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          message: validation.message,
        });
      }

      for (const [key, value] of Object.entries(
        req.body.purchasingPermissions,
      )) {
        updates[`purchasingPermissions.${key}`] = value;
      }
    }

    // Validate and update maintenance permissions individually.
    if (req.body.maintenancePermissions !== undefined) {
      const validation = validatePermissions(
        req.body.maintenancePermissions,
        maintenancePermissionKeys,
      );

      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          message: validation.message,
        });
      }

      for (const [key, value] of Object.entries(
        req.body.maintenancePermissions,
      )) {
        updates[`maintenancePermissions.${key}`] = value;
      }
    }

    if (
      updates.isActive !== undefined &&
      typeof updates.isActive !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false.",
      });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one department field to update.",
      });
    }

    const department = await HospitalDepartment.findOneAndUpdate(
      {
        _id: req.params.departmentId,
        hospital: hospital._id,
      },
      { $set: updates },
      {
        new: true,
        runValidators: true,
      },
    ).populate("headOfDepartment", "firstName lastName email role");

    if (!department) {
      return res.status(404).json({
        success: false,
        message: "Hospital department not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Hospital department updated successfully.",
      department,
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateError(error, res);

    if (duplicateResponse) return duplicateResponse;

    console.error("Update hospital department error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update hospital department.",
    });
  }
};

// ACTIVATE OR DEACTIVATE DEPARTMENT
export const updateHospitalDepartmentStatus = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { isActive } = req.body;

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

    const department = await HospitalDepartment.findOneAndUpdate(
      {
        _id: req.params.departmentId,
        hospital: hospital._id,
      },
      { $set: { isActive } },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!department) {
      return res.status(404).json({
        success: false,
        message: "Hospital department not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Department ${isActive ? "activated" : "deactivated"} successfully.`,
      department,
    });
  } catch (error) {
    console.error("Update hospital department status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update department status.",
    });
  }
};
