import crypto from "crypto";
import mongoose from "mongoose";
import { createMedicalEquipmentMaintenanceSchema } from "../schemas.js";

import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import MedicalEquipment from "../models/medicalEquipment.model.js";
import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentMaintenance from "../models/medicalEquipmentMaintenance.model.js";
import MedicalEquipmentMaintenanceAudit from "../models/medicalEquipmentMaintenanceAudit.model.js";

import {
  medicalEquipmentMaintenanceQuerySchema,
  assignMedicalEquipmentTechnicianSchema,
  updateMedicalEquipmentMaintenanceStatusSchema,
  updateMedicalEquipmentMaintenanceCostSchema,
} from "../schemas.js";
import HospitalStaff from "../models/hospitalStaff.model.js";
import HospitalDepartmentMember from "../models/hospitalDepartmentMember.model.js";

const createMaintenanceError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) {
    error.errors = errors;
  }

  return error;
};

const generateMaintenanceNumber = () => {
  return `MNT-${Date.now()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
};

export const createMedicalEquipmentMaintenance = async ({
  user,
  maintenanceData,
}) => {
  if (!user?._id) {
    throw createMaintenanceError(
      401,
      "Authenticated user identification is required.",
    );
  }

  const validation =
    createMedicalEquipmentMaintenanceSchema.safeParse(maintenanceData);

  if (!validation.success) {
    throw createMaintenanceError(
      400,
      "Invalid medical equipment maintenance information.",
      validation.error.flatten(),
    );
  }

  const {
    equipmentId,
    orderId,
    departmentId,
    maintenanceType,
    priority,
    issueTitle,
    issueDescription,
    scheduledDate,
    notes,
  } = validation.data;

  const order = await MedicalEquipmentOrder.findOne({
    _id: orderId,
    status: "delivered",
    "items.equipment": equipmentId,
  }).select("_id hospital department items status");

  if (!order) {
    throw createMaintenanceError(
      404,
      "No delivered hospital equipment order containing this equipment was found.",
    );
  }

  const orderItem = order.items.find(
    (item) => item.equipment?.toString() === equipmentId,
  );

  if (!orderItem) {
    throw createMaintenanceError(
      404,
      "The selected equipment was not found in the delivered order.",
    );
  }

  const effectiveDepartmentId =
    departmentId || order.department?.toString() || null;

  if (
    order.department &&
    effectiveDepartmentId !== order.department.toString()
  ) {
    throw createMaintenanceError(
      400,
      "The maintenance department must match the department that placed the delivered equipment order.",
    );
  }

  const access = await getHospitalMaintenanceAccess({
    user,
    hospitalId: order.hospital,
    departmentId: effectiveDepartmentId,
    permission: "canCreateMaintenanceRequests",
  });

  if (!access.isHospitalOwner && !effectiveDepartmentId) {
    throw createMaintenanceError(
      400,
      "Hospital staff must select an authorized department when reporting equipment maintenance.",
    );
  }

  const hospital = await HospitalProfile.findById(access.hospitalId).select(
    "_id hospitalName",
  );

  if (!hospital) {
    throw createMaintenanceError(404, "Hospital profile not found.");
  }

  const equipment = await MedicalEquipment.findById(equipmentId).select(
    "_id equipmentName brand modelNumber",
  );

  if (!equipment) {
    throw createMaintenanceError(
      404,
      "The equipment record could not be found.",
    );
  }

  let department = null;

  if (effectiveDepartmentId) {
    department = await HospitalDepartment.findOne({
      _id: effectiveDepartmentId,
      hospital: hospital._id,
      isActive: true,
    }).select("_id departmentName");

    if (!department) {
      throw createMaintenanceError(
        404,
        "The selected hospital department was not found or is inactive.",
      );
    }
  }

  const initialStatus = scheduledDate ? "scheduled" : "reported";

  const maintenanceNumber = generateMaintenanceNumber();

  const maintenance = await MedicalEquipmentMaintenance.create({
    maintenanceNumber,
    equipment: equipment._id,
    hospital: hospital._id,
    order: order._id,
    department: department?._id || null,
    maintenanceType,
    priority,
    status: initialStatus,
    issueTitle,
    issueDescription,
    reportedAt: new Date(),
    scheduledDate: scheduledDate || null,
    notes: notes || "",
    currency: "KES",
    createdBy: user._id,
  });

  await MedicalEquipmentMaintenanceAudit.create({
    maintenance: maintenance._id,
    equipment: equipment._id,
    hospital: hospital._id,
    order: order._id,
    performedBy: user._id,
    action: "maintenance-created",
    previousStatus: null,
    newStatus: initialStatus,
    notes: department
      ? `Maintenance request created for ${department.departmentName}.`
      : "Hospital maintenance request created.",
    metadata: {
      maintenanceType,
      priority,
      equipmentName: equipment.equipmentName,
      orderId: order._id,
      scheduledDate: scheduledDate || null,
    },
  });

  await maintenance.populate([
    {
      path: "equipment",
      select: "equipmentName brand modelNumber category image",
    },
    {
      path: "hospital",
      select: "hospitalName registrationNumber phone email",
    },
    {
      path: "order",
      select: "orderNumber status deliveredAt",
    },
    {
      path: "department",
      select: "departmentName departmentCode",
    },
    {
      path: "createdBy",
      select: "name email role",
    },
  ]);

  return maintenance;
};

// MAINTENANCE QUERY ERROR
const createMaintenanceQueryError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) {
    error.errors = errors;
  }

  return error;
};

// POPULATE MAINTENANCE RECORD
const populateMaintenance = (query) =>
  query.populate([
    {
      path: "equipment",
      select: "equipmentName brand modelNumber category image",
    },
    {
      path: "hospital",
      select: "hospitalName registrationNumber phone email address",
    },
    {
      path: "order",
      select: "orderNumber status deliveredAt",
    },
    {
      path: "department",
      select: "departmentName departmentCode",
    },
    {
      path: "assignedTechnician",
      populate: {
        path: "user",
        select: "name email phone",
      },
    },
    {
      path: "assignedBy",
      select: "name email role",
    },
    {
      path: "createdBy",
      select: "name email role",
    },
  ]);

// GET AUTHORIZED MAINTENANCE FILTER
const getMaintenanceAccessFilter = async ({
  user,
  departmentId = null,
  permission = "canViewMaintenance",
}) => {
  const access = await getHospitalMaintenanceAccess({
    user,
    departmentId,
    permission,
  });

  const filter = {
    hospital: access.hospitalId,
  };

  if (!access.isHospitalOwner) {
    filter.department = {
      $in: access.departmentIds || [],
    };
  }

  if (departmentId) {
    filter.department = departmentId;
  }

  return {
    access,
    filter,
  };
};

// GET MY HOSPITAL MAINTENANCE RECORDS
export const getMyMedicalEquipmentMaintenance = async ({
  user,
  query = {},
}) => {
  const validation = medicalEquipmentMaintenanceQuerySchema.safeParse(query);

  if (!validation.success) {
    throw createMaintenanceQueryError(
      400,
      "Invalid maintenance query filters.",
      validation.error.flatten(),
    );
  }

  const {
    equipmentId,
    departmentId,
    status,
    maintenanceType,
    priority,
    startDate,
    endDate,
    page,
    limit,
    sortOrder,
  } = validation.data;

  const { filter } = await getMaintenanceAccessFilter({
    user,
    departmentId,
  });

  if (equipmentId) {
    filter.equipment = equipmentId;
  }

  if (status) {
    filter.status = status;
  }

  if (maintenanceType) {
    filter.maintenanceType = maintenanceType;
  }

  if (priority) {
    filter.priority = priority;
  }

  if (startDate || endDate) {
    filter.reportedAt = {};

    if (startDate) {
      filter.reportedAt.$gte = startDate;
    }

    if (endDate) {
      const inclusiveEndDate = new Date(endDate);
      inclusiveEndDate.setHours(23, 59, 59, 999);
      filter.reportedAt.$lte = inclusiveEndDate;
    }
  }

  const skip = (page - 1) * limit;

  const [maintenanceRecords, total] = await Promise.all([
    populateMaintenance(
      MedicalEquipmentMaintenance.find(filter)
        .sort({ createdAt: sortOrder === "asc" ? 1 : -1 })
        .skip(skip)
        .limit(limit),
    ),
    MedicalEquipmentMaintenance.countDocuments(filter),
  ]);

  return {
    maintenanceRecords,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// GET MAINTENANCE RECORD DETAILS
export const getMedicalEquipmentMaintenanceDetails = async ({
  user,
  maintenanceId,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(
    maintenanceId,
  ).select("hospital department");

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  const { filter } = await getMaintenanceAccessFilter({
    user,
    departmentId: maintenance.department || null,
  });

  const record = await populateMaintenance(
    MedicalEquipmentMaintenance.findOne({
      _id: maintenanceId,
      ...filter,
    }),
  );

  if (!record) {
    throw createMaintenanceQueryError(
      404,
      "Maintenance record not found or you do not have permission to access it.",
    );
  }

  return record;
};

import { updateMedicalEquipmentMaintenanceScheduleSchema } from "../schemas.js";
import { getHospitalMaintenanceAccess } from "./hospitalMaintenanceAccess.service.js";

// SCHEDULE OR RESCHEDULE EQUIPMENT MAINTENANCE
export const updateMedicalEquipmentMaintenanceSchedule = async ({
  user,
  maintenanceId,
  scheduleData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const validation =
    updateMedicalEquipmentMaintenanceScheduleSchema.safeParse(scheduleData);

  if (!validation.success) {
    throw createMaintenanceQueryError(
      400,
      "Invalid maintenance schedule information.",
      validation.error.flatten(),
    );
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(maintenanceId);

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  const { filter } = await getMaintenanceAccessFilter({
    user,
    departmentId: maintenance.department || null,
    permission: "canManageMaintenance",
  });

  const authorizedMaintenance = await MedicalEquipmentMaintenance.findOne({
    _id: maintenanceId,
    ...filter,
  });

  if (!authorizedMaintenance) {
    throw createMaintenanceQueryError(
      404,
      "Maintenance record not found or you do not have permission to manage it.",
    );
  }

  if (
    ["in-progress", "awaiting-parts", "completed", "cancelled"].includes(
      authorizedMaintenance.status,
    )
  ) {
    throw createMaintenanceQueryError(
      400,
      "The maintenance schedule cannot be changed in its current status.",
    );
  }

  const previousScheduledDate = authorizedMaintenance.scheduledDate || null;

  const previousStatus = authorizedMaintenance.status;

  authorizedMaintenance.scheduledDate = validation.data.scheduledDate;

  if (authorizedMaintenance.status === "reported") {
    authorizedMaintenance.status = "scheduled";
  }

  if (validation.data.notes !== undefined) {
    authorizedMaintenance.notes = validation.data.notes;
  }

  await authorizedMaintenance.save();

  await MedicalEquipmentMaintenanceAudit.create({
    maintenance: authorizedMaintenance._id,
    equipment: authorizedMaintenance.equipment,
    hospital: authorizedMaintenance.hospital,
    order: authorizedMaintenance.order,
    performedBy: user._id,
    action: "maintenance-scheduled",
    previousStatus,
    newStatus: authorizedMaintenance.status,
    notes: validation.data.notes || "Maintenance schedule created or updated.",
    metadata: {
      previousScheduledDate,
      newScheduledDate: authorizedMaintenance.scheduledDate,
    },
  });

  return populateMaintenance(
    MedicalEquipmentMaintenance.findById(authorizedMaintenance._id),
  );
};

// ASSIGN OR REASSIGN MAINTENANCE TECHNICIAN
export const assignMedicalEquipmentMaintenanceTechnician = async ({
  user,
  maintenanceId,
  assignmentData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const validation =
    assignMedicalEquipmentTechnicianSchema.safeParse(assignmentData);

  if (!validation.success) {
    throw createMaintenanceQueryError(
      400,
      "Invalid technician assignment information.",
      validation.error.flatten(),
    );
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(maintenanceId);

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  const { filter } = await getMaintenanceAccessFilter({
    user,
    departmentId: maintenance.department || null,
    permission: "canAssignTechnicians",
  });

  const authorizedMaintenance = await MedicalEquipmentMaintenance.findOne({
    _id: maintenanceId,
    ...filter,
  });

  if (!authorizedMaintenance) {
    throw createMaintenanceQueryError(
      404,
      "Maintenance record not found or you do not have permission to assign technicians.",
    );
  }

  if (
    ["in-progress", "awaiting-parts", "completed", "cancelled"].includes(
      authorizedMaintenance.status,
    )
  ) {
    throw createMaintenanceQueryError(
      400,
      "A technician cannot be assigned in the current maintenance status.",
    );
  }

  const technician = await HospitalStaff.findOne({
    _id: validation.data.technicianId,
    hospital: authorizedMaintenance.hospital,
    employmentStatus: "active",
  });

  if (!technician) {
    throw createMaintenanceQueryError(
      404,
      "The selected technician is not an active employee of this hospital.",
    );
  }

  if (authorizedMaintenance.department) {
    const technicianMembership = await HospitalDepartmentMember.findOne({
      hospital: authorizedMaintenance.hospital,
      department: authorizedMaintenance.department,
      user: technician.user,
      isActive: true,
    }).select("_id");

    if (!technicianMembership) {
      throw createMaintenanceQueryError(
        400,
        "The technician must be an active member of the maintenance department.",
      );
    }
  }

  const previousTechnician = authorizedMaintenance.assignedTechnician || null;

  const isReassignment = Boolean(previousTechnician);
  const previousStatus = authorizedMaintenance.status;
  const previousJobTitle = technician.jobTitle;

  // Update the employee's hospital position.
  // Their User.role and employmentStatus remain unchanged.
  technician.jobTitle = "Technician";
  await technician.save();

  authorizedMaintenance.assignedTechnician = technician._id;
  authorizedMaintenance.assignedBy = user._id;
  authorizedMaintenance.assignedAt = new Date();
  authorizedMaintenance.status = "assigned";

  await authorizedMaintenance.save();

  await MedicalEquipmentMaintenanceAudit.create({
    maintenance: authorizedMaintenance._id,
    equipment: authorizedMaintenance.equipment,
    hospital: authorizedMaintenance.hospital,
    order: authorizedMaintenance.order,
    performedBy: user._id,
    action: isReassignment ? "technician-reassigned" : "technician-assigned",
    previousStatus,
    newStatus: "assigned",
    previousTechnician,
    newTechnician: technician._id,
    notes:
      validation.data.notes ||
      (isReassignment
        ? "Maintenance technician reassigned."
        : "Maintenance technician assigned."),
    metadata: {
      technicianId: technician._id,
      technicianUserId: technician.user,
      previousJobTitle,
      newJobTitle: "Technician",
    },
  });

  return populateMaintenance(
    MedicalEquipmentMaintenance.findById(authorizedMaintenance._id),
  );
};

// UPDATE EQUIPMENT MAINTENANCE STATUS
export const updateMedicalEquipmentMaintenanceStatus = async ({
  user,
  maintenanceId,
  statusData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const validation =
    updateMedicalEquipmentMaintenanceStatusSchema.safeParse(statusData);

  if (!validation.success) {
    throw createMaintenanceQueryError(
      400,
      "Invalid maintenance status information.",
      validation.error.flatten(),
    );
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(maintenanceId);

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  // Check whether the current user is the assigned technician.
  const technician = await HospitalStaff.findOne({
    user: user._id,
    hospital: maintenance.hospital,
    employmentStatus: "active",
  }).select("_id");

  const isAssignedTechnician =
    technician &&
    maintenance.assignedTechnician?.toString() === technician._id.toString();

  // Otherwise, require hospital maintenance management permission.
  if (!isAssignedTechnician) {
    const { filter } = await getMaintenanceAccessFilter({
      user,
      departmentId: maintenance.department || null,
      permission: "canManageMaintenance",
    });

    const authorizedMaintenance = await MedicalEquipmentMaintenance.findOne({
      _id: maintenanceId,
      ...filter,
    });

    if (!authorizedMaintenance) {
      throw createMaintenanceQueryError(
        403,
        "You do not have permission to update this maintenance record.",
      );
    }
  }

  const newStatus = validation.data.status;
  const previousStatus = maintenance.status;

  // Define permitted status transitions.
  const allowedTransitions = {
    reported: ["in-progress", "cancelled"],
    scheduled: ["in-progress", "cancelled"],
    assigned: ["in-progress", "cancelled"],
    "in-progress": ["awaiting-parts", "completed"],
    "awaiting-parts": ["in-progress"],
    completed: [],
    cancelled: [],
  };

  if (!allowedTransitions[previousStatus]?.includes(newStatus)) {
    throw createMaintenanceQueryError(
      400,
      `Maintenance cannot transition from ${previousStatus} to ${newStatus}.`,
    );
  }

  if (newStatus === "in-progress" && !maintenance.assignedTechnician) {
    throw createMaintenanceQueryError(
      400,
      "A technician must be assigned before maintenance can start.",
    );
  }

  if (newStatus === "in-progress" && !maintenance.startedAt) {
    maintenance.startedAt = new Date();
  }

  if (newStatus === "completed") {
    maintenance.completedAt = new Date();
    maintenance.workPerformed = validation.data.workPerformed;
  }

  if (newStatus === "cancelled") {
    maintenance.cancellationReason = validation.data.cancellationReason;
  }

  maintenance.status = newStatus;

  await maintenance.save();

  const auditActions = {
    "in-progress": "maintenance-started",
    "awaiting-parts": "maintenance-awaiting-parts",
    completed: "maintenance-completed",
    cancelled: "maintenance-cancelled",
  };

  await MedicalEquipmentMaintenanceAudit.create({
    maintenance: maintenance._id,
    equipment: maintenance.equipment,
    hospital: maintenance.hospital,
    order: maintenance.order,
    performedBy: user._id,
    action: auditActions[newStatus],
    previousStatus,
    newStatus,
    notes:
      validation.data.workPerformed ||
      validation.data.cancellationReason ||
      `Maintenance status changed from ${previousStatus} to ${newStatus}.`,
    metadata: {
      assignedTechnician: maintenance.assignedTechnician,
      startedAt: maintenance.startedAt,
      completedAt: maintenance.completedAt,
    },
  });

  return populateMaintenance(
    MedicalEquipmentMaintenance.findById(maintenance._id),
  );
};

// UPDATE EQUIPMENT MAINTENANCE REPAIR COSTS
export const updateMedicalEquipmentMaintenanceCosts = async ({
  user,
  maintenanceId,
  costData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const validation =
    updateMedicalEquipmentMaintenanceCostSchema.safeParse(costData);

  if (!validation.success) {
    throw createMaintenanceQueryError(
      400,
      "Invalid maintenance cost information.",
      validation.error.flatten(),
    );
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(maintenanceId);

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  const { filter } = await getMaintenanceAccessFilter({
    user,
    departmentId: maintenance.department || null,
    permission: "canManageMaintenance",
  });

  const authorizedMaintenance = await MedicalEquipmentMaintenance.findOne({
    _id: maintenanceId,
    ...filter,
  });

  if (!authorizedMaintenance) {
    throw createMaintenanceQueryError(
      403,
      "You do not have permission to manage this maintenance record.",
    );
  }

  if (authorizedMaintenance.status !== "completed") {
    throw createMaintenanceQueryError(
      400,
      "Repair costs can only be finalized after maintenance is completed.",
    );
  }

  const { laborCost, additionalCost, partsUsed } = validation.data;

  // Calculate parts cost on the server.
  const calculatedPartsCost = partsUsed.reduce(
    (total, part) => total + part.quantity * part.unitCost,
    0,
  );

  const totalRepairCost = laborCost + calculatedPartsCost + additionalCost;

  if (!Number.isFinite(totalRepairCost)) {
    throw createMaintenanceQueryError(
      400,
      "The calculated repair cost is invalid.",
    );
  }

  const previousCosts = {
    laborCost: authorizedMaintenance.laborCost || 0,
    partsCost: authorizedMaintenance.partsCost || 0,
    additionalCost: authorizedMaintenance.additionalCost || 0,
    totalRepairCost: authorizedMaintenance.totalRepairCost || 0,
  };

  authorizedMaintenance.laborCost = laborCost;
  authorizedMaintenance.partsCost = calculatedPartsCost;
  authorizedMaintenance.additionalCost = additionalCost;
  authorizedMaintenance.partsUsed = partsUsed;
  authorizedMaintenance.totalRepairCost = totalRepairCost;
  authorizedMaintenance.currency = "KES";

  await authorizedMaintenance.save();

  await MedicalEquipmentMaintenanceAudit.create({
    maintenance: authorizedMaintenance._id,
    equipment: authorizedMaintenance.equipment,
    hospital: authorizedMaintenance.hospital,
    order: authorizedMaintenance.order,
    performedBy: user._id,
    action: "maintenance-cost-updated",
    amount: totalRepairCost,
    notes: "Equipment maintenance repair costs updated.",
    metadata: {
      previousCosts,
      newCosts: {
        laborCost,
        partsCost: calculatedPartsCost,
        additionalCost,
        totalRepairCost,
      },
      partsUsed,
      currency: "KES",
    },
  });

  return populateMaintenance(
    MedicalEquipmentMaintenance.findById(authorizedMaintenance._id),
  );
};

// GET EQUIPMENT MAINTENANCE AUDIT HISTORY
export const getMedicalEquipmentMaintenanceAuditHistory = async ({
  user,
  maintenanceId,
}) => {
  if (!mongoose.Types.ObjectId.isValid(maintenanceId)) {
    throw createMaintenanceQueryError(400, "Invalid maintenance record ID.");
  }

  const maintenance = await MedicalEquipmentMaintenance.findById(
    maintenanceId,
  ).select("_id hospital department assignedTechnician");

  if (!maintenance) {
    throw createMaintenanceQueryError(404, "Maintenance record not found.");
  }

  // Allow the assigned active technician to view their own history.
  const technician = await HospitalStaff.findOne({
    user: user._id,
    hospital: maintenance.hospital,
    employmentStatus: "active",
  }).select("_id");

  const isAssignedTechnician =
    technician &&
    maintenance.assignedTechnician?.toString() === technician._id.toString();

  // Other users must have maintenance viewing permission.
  if (!isAssignedTechnician) {
    const { filter } = await getMaintenanceAccessFilter({
      user,
      departmentId: maintenance.department || null,
      permission: "canViewMaintenance",
    });

    const authorizedMaintenance = await MedicalEquipmentMaintenance.findOne({
      _id: maintenanceId,
      ...filter,
    }).select("_id");

    if (!authorizedMaintenance) {
      throw createMaintenanceQueryError(
        403,
        "You do not have permission to view this maintenance history.",
      );
    }
  }

  const history = await MedicalEquipmentMaintenanceAudit.find({
    maintenance: maintenanceId,
  })
    .populate("performedBy", "name email role")
    .populate({
      path: "previousTechnician",
      select: "jobTitle staffNumber",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .populate({
      path: "newTechnician",
      select: "jobTitle staffNumber",
      populate: {
        path: "user",
        select: "name email",
      },
    })
    .sort({ createdAt: -1 });

  return {
    maintenanceId: maintenance._id,
    count: history.length,
    history,
  };
};
