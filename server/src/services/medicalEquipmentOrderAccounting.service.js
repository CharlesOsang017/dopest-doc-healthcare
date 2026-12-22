import HospitalProcurementBudget from "../models/hospitalProcurementBudget.model.js";
import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";

const createAccountingError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const releaseMedicalEquipmentOrderBudget = async ({
  order,
  performedBy,
  notes = "",
  session,
}) => {
  if (!order.budget || order.budgetReservationStatus !== "reserved") {
    return;
  }

  const updatedOrder = await MedicalEquipmentOrder.findOneAndUpdate(
    {
      _id: order._id,
      budgetReservationStatus: "reserved",
    },
    {
      $set: { budgetReservationStatus: "released" },
    },
    { returnDocument: "after", session },
  );

  if (!updatedOrder) {
    throw createAccountingError(
      409,
      "The equipment order budget reservation has already changed.",
    );
  }

  const budget = await HospitalProcurementBudget.findOneAndUpdate(
    {
      _id: order.budget,
      reservedAmount: { $gte: order.totalAmount },
    },
    {
      $inc: { reservedAmount: -order.totalAmount },
      $set: {
        status: "active",
        updatedBy: performedBy,
      },
    },
    { returnDocument: "after", session },
  );

  if (!budget) {
    throw createAccountingError(
      409,
      "Unable to release the equipment order's budget reservation.",
    );
  }

  await MedicalEquipmentOrderAudit.create(
    [
      {
        order: order._id,
        hospital: order.hospital,
        supplier: order.supplier,
        performedBy,
        action: "budget-released",
        previousStatus: order.status,
        newStatus: order.status,
        budget: order.budget,
        amount: order.totalAmount,
        notes:
          notes || "Medical equipment procurement budget reservation released.",
      },
    ],
    { session },
  );
};

export const spendMedicalEquipmentOrderBudget = async ({
  order,
  performedBy,
  session,
}) => {
  if (!order.budget || order.budgetReservationStatus !== "reserved") {
    throw createAccountingError(
      400,
      "The equipment order has no active budget reservation to spend.",
    );
  }

  const updatedOrder = await MedicalEquipmentOrder.findOneAndUpdate(
    {
      _id: order._id,
      budgetReservationStatus: "reserved",
    },
    {
      $set: { budgetReservationStatus: "spent" },
    },
    { returnDocument: "after", session },
  );

  if (!updatedOrder) {
    throw createAccountingError(
      409,
      "The equipment order budget reservation has already changed.",
    );
  }

  const budget = await HospitalProcurementBudget.findOneAndUpdate(
    {
      _id: order.budget,
      reservedAmount: { $gte: order.totalAmount },
    },
    {
      $inc: {
        reservedAmount: -order.totalAmount,
        spentAmount: order.totalAmount,
      },
      $set: { updatedBy: performedBy },
    },
    { returnDocument: "after", session },
  );

  if (!budget) {
    throw createAccountingError(
      409,
      "Unable to transfer the equipment order reservation into budget spending.",
    );
  }

  const status =
    budget.reservedAmount + budget.spentAmount >= budget.allocatedAmount
      ? "exhausted"
      : "active";

  await HospitalProcurementBudget.updateOne(
    { _id: budget._id },
    { $set: { status } },
    { session },
  );

  await MedicalEquipmentOrderAudit.create(
    [
      {
        order: order._id,
        hospital: order.hospital,
        supplier: order.supplier,
        performedBy,
        action: "budget-spent",
        previousStatus: order.status,
        newStatus: order.status,
        budget: order.budget,
        amount: order.totalAmount,
        notes: `Spent ${order.totalAmount.toFixed(2)} ${order.currency} from the hospital procurement budget after equipment delivery.`,
      },
    ],
    { session },
  );
};
