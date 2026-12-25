import HospitalProfile from "../models/hospitalProfile.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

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
import User from "../models/user.model.js";

const handleError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message: error.message || "An unexpected error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

const getReferenceId = (reference) => {
  if (!reference) return null;

  return reference._id || reference;
};

const notifyMaintenanceUsers = async ({
  userIds = [],
  actorId,
  event,
  subject,
  message,
  excludeActor = true,
}) => {
  try {
    const uniqueUserIds = [
      ...new Set(
        userIds
          .filter(Boolean)
          .map((id) => id.toString())
          .filter((id) => !excludeActor || id !== actorId?.toString()),
      ),
    ];

    const notifiedPhoneNumbers = new Set();

    const deliveryTasks = uniqueUserIds.map(async (userId) => {
      const user = await User.findById(userId).select("phone").lean();

      let channels = ["email", "sms"];

      if (user?.phone?.trim()) {
        const normalizedPhone = user.phone.trim().replace(/[^\d+]/g, "");

        if (notifiedPhoneNumbers.has(normalizedPhone)) {
          channels = ["email"];
        } else {
          notifiedPhoneNumbers.add(normalizedPhone);
        }
      }

      return notifyUser({
        userId,
        event,
        subject: `${subject} - Dopest Doc Healthcare`,
        message,
        smsMessage: message,
        channels,
      });
    });

    await Promise.allSettled(deliveryTasks);
  } catch (error) {
    console.error("Medical equipment maintenance notification error:", error);
  }
};

const getHospitalOwnerId = async (maintenance) => {
  try {
    const hospitalId = getReferenceId(maintenance?.hospital);

    if (!hospitalId) return null;

    const hospital = await HospitalProfile.findById(hospitalId)
      .select("user")
      .lean();

    return getReferenceId(hospital?.user);
  } catch (error) {
    console.error("Hospital owner lookup error:", error);
    return null;
  }
};

const getMaintenanceRecipients = (maintenance) => {
  return [
    getReferenceId(maintenance?.createdBy),
    getReferenceId(maintenance?.assignedTechnician?.user),
  ].filter(Boolean);
};

// CREATE EQUIPMENT MAINTENANCE REQUEST
export const createMedicalEquipmentMaintenanceController = async (req, res) => {
  try {
    const maintenance = await createMedicalEquipmentMaintenance({
      user: req.user,
      maintenanceData: req.body,
    });

    const hospitalOwnerId = await getHospitalOwnerId(maintenance);

    await notifyMaintenanceUsers({
      userIds: [hospitalOwnerId],
      actorId: req.user._id,
      excludeActor: false,
      event: "medical-equipment-maintenance-created",
      subject: "New Equipment Maintenance Request",
      message: `A new maintenance request (${maintenance.maintenanceNumber}) has been submitted for ${maintenance.equipment?.equipmentName || "hospital equipment"}. Priority: ${maintenance.priority}. Please log in to Dopest Doc Healthcare to review it.`,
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

    const scheduledDate = maintenance.scheduledDate
      ? new Date(maintenance.scheduledDate).toLocaleString("en-KE", {
          timeZone: "Africa/Nairobi",
        })
      : "Not specified";

    await notifyMaintenanceUsers({
      userIds: getMaintenanceRecipients(maintenance),
      actorId: req.user._id,
      excludeActor: false,
      event: "medical-equipment-maintenance-scheduled",
      subject: "Equipment Maintenance Scheduled",
      message: `Maintenance request ${maintenance.maintenanceNumber} has been scheduled or rescheduled for ${scheduledDate}. Please log in to Dopest Doc Healthcare for details.`,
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

    const technicianUserId = getReferenceId(
      maintenance.assignedTechnician?.user,
    );

    await notifyMaintenanceUsers({
      userIds: [technicianUserId, getReferenceId(maintenance.createdBy)],
      actorId: req.user._id,
      event: "medical-equipment-maintenance-technician-assigned",
      subject: "Equipment Maintenance Assignment",
      message: `You have been assigned maintenance request ${maintenance.maintenanceNumber} for ${maintenance.equipment?.equipmentName || "hospital equipment"}. Please log in to Dopest Doc Healthcare to review the assignment.`,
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

    const statusMessages = {
      "in-progress": "Equipment maintenance work has started.",
      "awaiting-parts": "Equipment maintenance is awaiting replacement parts.",
      completed: "Equipment maintenance has been completed.",
      cancelled: "Equipment maintenance has been cancelled.",
    };

    const statusSubjects = {
      "in-progress": "Equipment Maintenance Started",
      "awaiting-parts": "Equipment Maintenance Awaiting Parts",
      completed: "Equipment Maintenance Completed",
      cancelled: "Equipment Maintenance Cancelled",
    };

    const message =
      statusMessages[maintenance.status] ||
      `Equipment maintenance status changed to ${maintenance.status}.`;

    await notifyMaintenanceUsers({
      userIds: getMaintenanceRecipients(maintenance),
      actorId: req.user._id,
      excludeActor: false,
      event: `medical-equipment-maintenance-${maintenance.status}`,
      subject:
        statusSubjects[maintenance.status] || "Equipment Maintenance Update",
      message: `${message} Maintenance reference: ${maintenance.maintenanceNumber}. Please log in to Dopest Doc Healthcare for details.`,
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

    const totalRepairCost = Number(
      maintenance.totalRepairCost || 0,
    ).toLocaleString("en-KE");

    const hospitalOwnerId = await getHospitalOwnerId(maintenance);

    await notifyMaintenanceUsers({
      userIds: [...getMaintenanceRecipients(maintenance), hospitalOwnerId],
      actorId: req.user._id,
      event: "medical-equipment-maintenance-cost-updated",
      subject: "Equipment Repair Costs Updated",
      message: `Repair costs for maintenance request ${maintenance.maintenanceNumber} have been updated. Total repair cost: KES ${totalRepairCost}. Please log in to Dopest Doc Healthcare to review the cost breakdown.`,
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
