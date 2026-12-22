import {
  createMedicalEquipmentMaintenance,
  getMyMedicalEquipmentMaintenance,
  getMedicalEquipmentMaintenanceDetails,
  updateMedicalEquipmentMaintenanceSchedule,
  assignMedicalEquipmentMaintenanceTechnician,
  updateMedicalEquipmentMaintenanceStatus,
  updateMedicalEquipmentMaintenanceCosts,
  getMedicalEquipmentMaintenanceAuditHistory,
} from "../services/medicalEquipmentMaintenance.service.js";

const handleError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message: error.message || "An unexpected error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

// CREATE EQUIPMENT MAINTENANCE REQUEST
export const createMedicalEquipmentMaintenanceController = async (req, res) => {
  try {
    const maintenance = await createMedicalEquipmentMaintenance({
      user: req.user,
      maintenanceData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Equipment maintenance request created successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Create equipment maintenance request");
  }
};

// GET MY HOSPITAL MAINTENANCE RECORDS
export const getMyMedicalEquipmentMaintenanceController = async (req, res) => {
  try {
    const result = await getMyMedicalEquipmentMaintenance({
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment maintenance records retrieved successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get hospital maintenance records");
  }
};

// GET MAINTENANCE RECORD DETAILS
export const getMedicalEquipmentMaintenanceDetailsController = async (
  req,
  res,
) => {
  try {
    const maintenance = await getMedicalEquipmentMaintenanceDetails({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment maintenance details retrieved successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Get maintenance details");
  }
};

// UPDATE MAINTENANCE SCHEDULE
export const updateMedicalEquipmentMaintenanceScheduleController = async (
  req,
  res,
) => {
  try {
    const maintenance = await updateMedicalEquipmentMaintenanceSchedule({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
      scheduleData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment maintenance schedule updated successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Update maintenance schedule");
  }
};

// ASSIGN OR REASSIGN MAINTENANCE TECHNICIAN
export const assignMedicalEquipmentMaintenanceTechnicianController = async (
  req,
  res,
) => {
  try {
    const maintenance = await assignMedicalEquipmentMaintenanceTechnician({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
      assignmentData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance technician assigned successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Assign maintenance technician");
  }
};

// UPDATE MAINTENANCE STATUS
export const updateMedicalEquipmentMaintenanceStatusController = async (
  req,
  res,
) => {
  try {
    const maintenance = await updateMedicalEquipmentMaintenanceStatus({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
      statusData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Maintenance status updated successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Update maintenance status");
  }
};

// UPDATE EQUIPMENT MAINTENANCE REPAIR COSTS
export const updateMedicalEquipmentMaintenanceCostsController = async (
  req,
  res,
) => {
  try {
    const maintenance = await updateMedicalEquipmentMaintenanceCosts({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
      costData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment maintenance repair costs updated successfully.",
      maintenance,
    });
  } catch (error) {
    return handleError(error, res, "Update maintenance repair costs");
  }
};

// GET EQUIPMENT MAINTENANCE AUDIT HISTORY
export const getMedicalEquipmentMaintenanceAuditHistoryController = async (
  req,
  res,
) => {
  try {
    const result = await getMedicalEquipmentMaintenanceAuditHistory({
      user: req.user,
      maintenanceId: req.params.maintenanceId,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment maintenance audit history retrieved successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get maintenance audit history");
  }
};
