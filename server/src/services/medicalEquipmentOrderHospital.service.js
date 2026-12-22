import mongoose from "mongoose";

import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";

import {
  cancelMedicalEquipmentOrderSchema,
  reviewMedicalEquipmentOrderApprovalSchema,
} from "../schemas.js";

import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

import { releaseMedicalEquipmentOrderBudget } from "./medicalEquipmentOrderAccounting.service.js";

import { restoreMedicalEquipmentOrderStock } from "./medicalEquipmentStock.service.js";

const createHospitalOrderError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const getHospitalAccess = async ({ user, order, permission }) => {
  const access = await getHospitalProcurementAccess({
    user,
    permission,
  });

  if (access.hospitalId.toString() !== order.hospital.toString()) {
    throw createHospitalOrderError(
      403,
      "You do not have access to this hospital equipment order.",
    );
  }

  if (!access.isHospitalOwner) {
    const departmentIds = (access.departmentIds || []).map((id) =>
      id.toString(),
    );

    if (
      !order.department ||
      !departmentIds.includes(order.department.toString())
    ) {
      throw createHospitalOrderError(
        403,
        "You do not have permission to manage orders for this department.",
      );
    }
  }

  return access;
};

const populateUpdatedOrder = async (order) => {
  await order.populate([
    {
      path: "hospital",
      select: "hospitalName registrationNumber phone email address",
    },
    {
      path: "department",
      select: "departmentName departmentCode",
    },
    {
      path: "supplier",
      select: "businessName registrationNumber phone email address",
    },
    {
      path: "budget",
      select:
        "budgetName allocatedAmount reservedAmount spentAmount currency approvalThreshold",
    },
    {
      path: "items.equipment",
      select: "equipmentName brand modelNumber category image price currency",
    },
    {
      path: "createdBy",
      select: "name email role",
    },
    {
      path: "approvedBy",
      select: "name email role",
    },
  ]);

  return order;
};

export const cancelMedicalEquipmentOrder = async ({
  user,
  orderId,
  cancellationData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createHospitalOrderError(400, "Invalid medical equipment order ID.");
  }

  const validation =
    cancelMedicalEquipmentOrderSchema.safeParse(cancellationData);

  if (!validation.success) {
    throw createHospitalOrderError(
      400,
      "Invalid equipment order cancellation information.",
      validation.error.flatten(),
    );
  }

  const { cancellationReason } = validation.data;
  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order =
        await MedicalEquipmentOrder.findById(orderId).session(session);

      if (!order) {
        throw createHospitalOrderError(
          404,
          "Medical equipment order not found.",
        );
      }

      await getHospitalAccess({
        user,
        order,
        permission: "canCreateOrders",
      });

      if (order.status !== "pending") {
        throw createHospitalOrderError(
          400,
          "Only pending medical equipment orders can be cancelled.",
        );
      }

      if (order.stockReservationStatus !== "reserved") {
        throw createHospitalOrderError(
          409,
          "The equipment stock reservation is no longer active.",
        );
      }

      const previousStatus = order.status;

      await restoreMedicalEquipmentOrderStock({
        order,
        performedBy: user._id,
        reason: "Equipment stock restored after hospital cancellation.",
        session,
      });

      await releaseMedicalEquipmentOrderBudget({
        order,
        performedBy: user._id,
        notes: "Procurement budget released after hospital cancellation.",
        session,
      });

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          status: "pending",
        },
        {
          $set: {
            status: "cancelled",
            cancellationReason,
          },
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createHospitalOrderError(
          409,
          "The order changed before it could be cancelled.",
        );
      }

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: order.supplier,
            performedBy: user._id,
            action: "order-cancelled",
            previousStatus,
            newStatus: "cancelled",
            previousApprovalStatus: order.approvalStatus,
            newApprovalStatus: order.approvalStatus,
            budget: order.budget,
            amount: order.totalAmount,
            notes: cancellationReason,
          },
        ],
        { session },
      );

      updatedOrder = await MedicalEquipmentOrder.findById(order._id).session(
        session,
      );
    });

    return await populateUpdatedOrder(updatedOrder);
  } finally {
    await session.endSession();
  }
};

export const approveMedicalEquipmentOrder = async ({
  user,
  orderId,
  approvalData = {},
}) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createHospitalOrderError(400, "Invalid medical equipment order ID.");
  }

  const validation = reviewMedicalEquipmentOrderApprovalSchema.safeParse({
    decision: "approve",
    notes: approvalData.notes || "",
  });

  if (!validation.success) {
    throw createHospitalOrderError(
      400,
      "Invalid approval information.",
      validation.error.flatten(),
    );
  }

  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order =
        await MedicalEquipmentOrder.findById(orderId).session(session);

      if (!order) {
        throw createHospitalOrderError(
          404,
          "Medical equipment order not found.",
        );
      }

      await getHospitalAccess({
        user,
        order,
        permission: "canApproveOrders",
      });

      if (
        order.status !== "pending" ||
        !order.approvalRequired ||
        order.approvalStatus !== "pending"
      ) {
        throw createHospitalOrderError(
          400,
          "This order is not awaiting hospital approval.",
        );
      }

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          status: "pending",
          approvalStatus: "pending",
        },
        {
          $set: {
            approvalStatus: "approved",
            approvedBy: user._id,
            approvedAt: new Date(),
            approvalNotes: validation.data.notes,
          },
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createHospitalOrderError(
          409,
          "The approval status changed before this operation completed.",
        );
      }

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: order.supplier,
            performedBy: user._id,
            action: "approval-approved",
            previousStatus: order.status,
            newStatus: order.status,
            previousApprovalStatus: "pending",
            newApprovalStatus: "approved",
            budget: order.budget,
            amount: order.totalAmount,
            notes:
              validation.data.notes ||
              "Hospital approved the medical equipment order.",
          },
        ],
        { session },
      );

      updatedOrder = await MedicalEquipmentOrder.findById(order._id).session(
        session,
      );
    });

    return await populateUpdatedOrder(updatedOrder);
  } finally {
    await session.endSession();
  }
};

export const rejectMedicalEquipmentOrderApproval = async ({
  user,
  orderId,
  approvalData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createHospitalOrderError(400, "Invalid medical equipment order ID.");
  }

  const validation = reviewMedicalEquipmentOrderApprovalSchema.safeParse({
    decision: "reject",
    notes: approvalData?.notes || "",
  });

  if (!validation.success) {
    throw createHospitalOrderError(
      400,
      "Invalid approval rejection information.",
      validation.error.flatten(),
    );
  }

  const rejectionReason = validation.data.notes.trim();

  if (rejectionReason.length < 3) {
    throw createHospitalOrderError(
      400,
      "Please provide an approval rejection reason of at least 3 characters.",
    );
  }

  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order =
        await MedicalEquipmentOrder.findById(orderId).session(session);

      if (!order) {
        throw createHospitalOrderError(
          404,
          "Medical equipment order not found.",
        );
      }

      await getHospitalAccess({
        user,
        order,
        permission: "canApproveOrders",
      });

      if (
        order.status !== "pending" ||
        !order.approvalRequired ||
        order.approvalStatus !== "pending"
      ) {
        throw createHospitalOrderError(
          400,
          "This order is not awaiting hospital approval.",
        );
      }

      if (order.stockReservationStatus !== "reserved") {
        throw createHospitalOrderError(
          409,
          "The equipment stock reservation is no longer active.",
        );
      }

      const previousStatus = order.status;

      await restoreMedicalEquipmentOrderStock({
        order,
        performedBy: user._id,
        reason: "Equipment stock restored after hospital approval rejection.",
        session,
      });

      await releaseMedicalEquipmentOrderBudget({
        order,
        performedBy: user._id,
        notes: "Procurement budget released after hospital approval rejection.",
        session,
      });

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          status: "pending",
          approvalStatus: "pending",
        },
        {
          $set: {
            status: "cancelled",
            approvalStatus: "rejected",
            approvalRejectionReason: rejectionReason,
            cancellationReason: rejectionReason,
          },
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createHospitalOrderError(
          409,
          "The order changed before approval rejection could be completed.",
        );
      }

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: order.supplier,
            performedBy: user._id,
            action: "approval-rejected",
            previousStatus,
            newStatus: "cancelled",
            previousApprovalStatus: "pending",
            newApprovalStatus: "rejected",
            budget: order.budget,
            amount: order.totalAmount,
            notes: rejectionReason,
          },
        ],
        { session },
      );

      updatedOrder = await MedicalEquipmentOrder.findById(order._id).session(
        session,
      );
    });

    return await populateUpdatedOrder(updatedOrder);
  } finally {
    await session.endSession();
  }
};
