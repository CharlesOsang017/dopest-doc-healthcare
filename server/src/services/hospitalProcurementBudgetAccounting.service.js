import HospitalProcurementOrder from "../models/hospitalProcurementOrder.model.js";
import HospitalProcurementBudget from "../models/hospitalProcurementBudget.model.js";
import HospitalProcurementAudit from "../models/hospitalProcurementAudit.model.js";

const createAccountingError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const releaseHospitalProcurementBudgetReservation = async ({
  order,
  performedBy,
  notes,
  session,
}) => {
  if (!order.budget || order.budgetReservationStatus !== "reserved") {
    return false;
  }

  const amount = Number(order.totalAmount.toFixed(2));

  const updatedOrder = await HospitalProcurementOrder.findOneAndUpdate(
    {
      _id: order._id,
      $or: [
        { budgetReservationStatus: "reserved" },
        { budgetReservationStatus: { $exists: false } },
      ],
    },
    {
      $set: {
        budgetReservationStatus: "released",
      },
    },
    {
      new: true,
      session,
    },
  );

  if (!updatedOrder) {
    throw createAccountingError(
      409,
      "The procurement budget reservation has already been processed.",
    );
  }

  const updatedBudget = await HospitalProcurementBudget.findOneAndUpdate(
    {
      _id: order.budget,
      reservedAmount: { $gte: amount },
      status: { $ne: "closed" },
    },
    {
      $inc: {
        reservedAmount: -amount,
      },
      $set: {
        status: "active",
        updatedBy: performedBy,
      },
    },
    {
      new: true,
      runValidators: true,
      session,
    },
  );

  if (!updatedBudget) {
    throw createAccountingError(
      409,
      "The reserved budget could not be released. Please review the budget balance.",
    );
  }

  await HospitalProcurementAudit.create(
    [
      {
        order: order._id,
        performedBy,
        action: "budget-released",
        previousStatus: order.status,
        newStatus: order.status,
        previousApprovalStatus: order.approvalStatus,
        newApprovalStatus: order.approvalStatus,
        budget: order.budget,
        amount,
        notes: notes || "Procurement budget reservation released.",
      },
    ],
    { session },
  );

  return true;
};

export const spendHospitalProcurementBudgetReservation = async ({
  order,
  performedBy,
  session,
}) => {
  if (!order.budget) {
    return false;
  }

  if (order.budgetReservationStatus !== "reserved") {
    throw createAccountingError(
      409,
      "This procurement order does not have an active budget reservation.",
    );
  }

  const amount = Number(order.totalAmount.toFixed(2));

  const updatedOrder = await HospitalProcurementOrder.findOneAndUpdate(
    {
      _id: order._id,
      budgetReservationStatus: "reserved",
    },
    {
      $set: {
        budgetReservationStatus: "spent",
      },
    },
    {
      new: true,
      session,
    },
  );

  if (!updatedOrder) {
    throw createAccountingError(
      409,
      "The procurement budget reservation has already been processed.",
    );
  }

  const budget = await HospitalProcurementBudget.findOne({
    _id: order.budget,
    reservedAmount: { $gte: amount },
    status: { $ne: "closed" },
  }).session(session);

  if (!budget) {
    throw createAccountingError(
      409,
      "The reserved budget could not be converted into spending.",
    );
  }

  const newSpentAmount = Number((budget.spentAmount + amount).toFixed(2));
  const newReservedAmount = Number((budget.reservedAmount - amount).toFixed(2));

  budget.reservedAmount = newReservedAmount;
  budget.spentAmount = newSpentAmount;
  budget.status =
    newReservedAmount + newSpentAmount >= budget.allocatedAmount
      ? "exhausted"
      : "active";
  budget.updatedBy = performedBy;

  await budget.save({ session });

  await HospitalProcurementAudit.create(
    [
      {
        order: order._id,
        performedBy,
        action: "budget-spent",
        previousStatus: order.status,
        newStatus: order.status,
        previousApprovalStatus: order.approvalStatus,
        newApprovalStatus: order.approvalStatus,
        budget: order.budget,
        amount,
        notes:
          "Reserved procurement amount converted into actual spending after delivery.",
      },
    ],
    { session },
  );

  return true;
};
