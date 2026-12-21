import mongoose from "mongoose";
import {
  createHospitalProcurementBudgetSchema,
  updateHospitalProcurementBudgetSchema,
} from "../schemas.js";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalProcurementBudget from "../models/hospitalProcurementBudget.model.js";

const createBudgetError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const getVerifiedHospital = async (userId) => {
  const hospital = await HospitalProfile.findOne({
    user: userId,
    licenseVerificationStatus: "verified",
  }).select("_id");

  if (!hospital) {
    throw createBudgetError(
      403,
      "A verified hospital profile is required to manage procurement budgets.",
    );
  }

  return hospital;
};

const ensureNoOverlappingBudget = async ({
  hospitalId,
  departmentId,
  periodStart,
  periodEnd,
  excludeBudgetId = null,
}) => {
  const query = {
    hospital: hospitalId,
    department: departmentId || null,
    status: "active",
    periodStart: { $lte: periodEnd },
    periodEnd: { $gte: periodStart },
  };

  if (excludeBudgetId) {
    query._id = { $ne: excludeBudgetId };
  }

  const existingBudget = await HospitalProcurementBudget.findOne(query);

  if (existingBudget) {
    throw createBudgetError(
      409,
      "An active budget already exists for this hospital or department during an overlapping period.",
    );
  }
};

export const createHospitalProcurementBudget = async ({ user, budgetData }) => {
  if (user?.role !== "hospital") {
    throw createBudgetError(
      403,
      "Only hospital owners can create procurement budgets.",
    );
  }

  const validation =
    createHospitalProcurementBudgetSchema.safeParse(budgetData);

  if (!validation.success) {
    throw createBudgetError(
      400,
      "Invalid procurement budget information.",
      validation.error.flatten(),
    );
  }

  const data = validation.data;
  const hospital = await getVerifiedHospital(user._id);

  let departmentId = null;

  if (data.departmentId) {
    const department = await HospitalDepartment.findOne({
      _id: data.departmentId,
      hospital: hospital._id,
      isActive: true,
    }).select("_id");

    if (!department) {
      throw createBudgetError(
        404,
        "The selected department was not found, is inactive, or does not belong to your hospital.",
      );
    }

    departmentId = department._id;
  }

  await ensureNoOverlappingBudget({
    hospitalId: hospital._id,
    departmentId,
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
  });

  try {
    return await HospitalProcurementBudget.create({
      hospital: hospital._id,
      department: departmentId,
      budgetName: data.budgetName,
      budgetType: data.budgetType,
      allocatedAmount: data.allocatedAmount,
      currency: data.currency.toUpperCase(),
      approvalThreshold: data.approvalThreshold,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      notes: data.notes,
      createdBy: user._id,
    });
  } catch (error) {
    if (error.code === 11000) {
      throw createBudgetError(
        409,
        "A duplicate procurement budget was detected.",
      );
    }

    throw error;
  }
};

export const getHospitalProcurementBudgets = async ({
  user,
  status,
  departmentId,
}) => {
  if (user?.role !== "hospital") {
    throw createBudgetError(
      403,
      "Only hospital owners can view procurement budgets.",
    );
  }

  const hospital = await getVerifiedHospital(user._id);

  const query = { hospital: hospital._id };

  if (status) {
    if (!["active", "exhausted", "closed"].includes(status)) {
      throw createBudgetError(400, "Invalid budget status filter.");
    }

    query.status = status;
  }

  if (departmentId) {
    if (!mongoose.Types.ObjectId.isValid(departmentId)) {
      throw createBudgetError(400, "Invalid hospital department ID.");
    }

    const department = await HospitalDepartment.findOne({
      _id: departmentId,
      hospital: hospital._id,
    }).select("_id");

    if (!department) {
      throw createBudgetError(404, "Hospital department not found.");
    }

    query.department = department._id;
  }

  return HospitalProcurementBudget.find(query)
    .populate("department", "departmentName departmentCode")
    .populate("createdBy", "firstName lastName email")
    .populate("updatedBy", "firstName lastName email")
    .sort({ periodStart: -1, createdAt: -1 });
};

export const updateHospitalProcurementBudget = async ({
  user,
  budgetId,
  updateData,
}) => {
  if (user?.role !== "hospital") {
    throw createBudgetError(
      403,
      "Only hospital owners can update procurement budgets.",
    );
  }

  if (!mongoose.Types.ObjectId.isValid(budgetId)) {
    throw createBudgetError(400, "Invalid procurement budget ID.");
  }

  const validation =
    updateHospitalProcurementBudgetSchema.safeParse(updateData);

  if (!validation.success) {
    throw createBudgetError(
      400,
      "Invalid procurement budget update information.",
      validation.error.flatten(),
    );
  }

  const updates = validation.data;
  const hospital = await getVerifiedHospital(user._id);

  const budget = await HospitalProcurementBudget.findOne({
    _id: budgetId,
    hospital: hospital._id,
  });

  if (!budget) {
    throw createBudgetError(404, "Procurement budget not found.");
  }

  if (budget.status === "closed") {
    throw createBudgetError(400, "Closed budgets cannot be modified.");
  }

  const allocatedAmount = updates.allocatedAmount ?? budget.allocatedAmount;

  if (allocatedAmount < budget.reservedAmount + budget.spentAmount) {
    throw createBudgetError(
      400,
      "The allocated amount cannot be lower than reserved funds plus actual expenditure.",
    );
  }

  const periodStart = budget.periodStart;
  const periodEnd = updates.periodEnd ?? budget.periodEnd;

  if (periodEnd <= periodStart) {
    throw createBudgetError(
      400,
      "Budget end date must be after its start date.",
    );
  }

  const approvalThreshold =
    updates.approvalThreshold ?? budget.approvalThreshold;

  if (approvalThreshold > allocatedAmount) {
    throw createBudgetError(
      400,
      "Approval threshold cannot exceed the allocated budget.",
    );
  }

  if (updates.status === "closed" && budget.reservedAmount > 0) {
    throw createBudgetError(
      400,
      "A budget with outstanding reserved funds cannot be closed.",
    );
  }

  if (budget.status === "active") {
    await ensureNoOverlappingBudget({
      hospitalId: hospital._id,
      departmentId: budget.department,
      periodStart,
      periodEnd,
      excludeBudgetId: budget._id,
    });
  }

  Object.assign(budget, updates, {
    updatedBy: user._id,
  });

  if (
    budget.status === "active" &&
    budget.reservedAmount + budget.spentAmount >= budget.allocatedAmount
  ) {
    budget.status = "exhausted";
  } else if (
    budget.status === "exhausted" &&
    budget.reservedAmount + budget.spentAmount < budget.allocatedAmount
  ) {
    budget.status = "active";
  }

  await budget.save();

  return budget.populate([
    { path: "department", select: "departmentName departmentCode" },
    { path: "updatedBy", select: "firstName lastName email" },
  ]);
};
