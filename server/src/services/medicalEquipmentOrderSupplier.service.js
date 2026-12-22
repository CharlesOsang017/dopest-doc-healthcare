import mongoose from "mongoose";

import SupplierProfile from "../models/supplierProfile.model.js";
import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";

import { releaseMedicalEquipmentOrderBudget } from "./medicalEquipmentOrderAccounting.service.js";

import { restoreMedicalEquipmentOrderStock } from "./medicalEquipmentStock.service.js";

const createSupplierOrderError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const getVerifiedSupplier = async (user, session) => {
  if (!user?._id || user.role !== "supplier") {
    throw createSupplierOrderError(
      403,
      "Only authenticated suppliers can manage incoming equipment orders.",
    );
  }

  const supplier = await SupplierProfile.findOne({
    user: user._id,
    verificationStatus: "verified",
  }).session(session);

  if (!supplier) {
    throw createSupplierOrderError(
      403,
      "A verified supplier profile is required.",
    );
  }

  return supplier;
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
  ]);

  return order;
};

export const acceptMedicalEquipmentOrder = async ({ user, orderId }) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createSupplierOrderError(400, "Invalid medical equipment order ID.");
  }

  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const supplier = await getVerifiedSupplier(user, session);

      const order = await MedicalEquipmentOrder.findOne({
        _id: orderId,
        supplier: supplier._id,
      }).session(session);

      if (!order) {
        throw createSupplierOrderError(
          404,
          "Medical equipment order not found.",
        );
      }

      if (order.status !== "pending") {
        throw createSupplierOrderError(
          400,
          "Only pending equipment orders can be accepted.",
        );
      }

      if (order.approvalStatus === "pending") {
        throw createSupplierOrderError(
          403,
          "This order requires hospital approval before you can accept it.",
        );
      }

      if (order.approvalStatus === "rejected") {
        throw createSupplierOrderError(
          400,
          "This order has been rejected by the hospital.",
        );
      }

      if (order.approvalRequired && order.approvalStatus !== "approved") {
        throw createSupplierOrderError(
          403,
          "Hospital approval is required before accepting this order.",
        );
      }

      const previousStatus = order.status;

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          supplier: supplier._id,
          status: "pending",
          approvalStatus: {
            $in: ["not-required", "approved"],
          },
        },
        {
          $set: {
            status: "accepted",
            acceptedAt: new Date(),
          },
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createSupplierOrderError(
          409,
          "The order changed before it could be accepted. Refresh and try again.",
        );
      }

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: supplier._id,
            performedBy: user._id,
            action: "order-accepted",
            previousStatus,
            newStatus: "accepted",
            previousApprovalStatus: order.approvalStatus,
            newApprovalStatus: order.approvalStatus,
            budget: order.budget,
            amount: order.totalAmount,
            notes: "Medical equipment order accepted by supplier.",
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

export const rejectMedicalEquipmentOrder = async ({
  user,
  orderId,
  rejectionReason,
}) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createSupplierOrderError(400, "Invalid medical equipment order ID.");
  }

  if (
    typeof rejectionReason !== "string" ||
    rejectionReason.trim().length < 3 ||
    rejectionReason.trim().length > 1000
  ) {
    throw createSupplierOrderError(
      400,
      "A rejection reason between 3 and 1000 characters is required.",
    );
  }

  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const supplier = await getVerifiedSupplier(user, session);

      const order = await MedicalEquipmentOrder.findOne({
        _id: orderId,
        supplier: supplier._id,
      }).session(session);

      if (!order) {
        throw createSupplierOrderError(
          404,
          "Medical equipment order not found.",
        );
      }

      if (order.status !== "pending") {
        throw createSupplierOrderError(
          400,
          "Only pending equipment orders can be rejected.",
        );
      }

      if (order.approvalStatus === "pending") {
        throw createSupplierOrderError(
          403,
          "This order is awaiting hospital approval and cannot be rejected yet.",
        );
      }

      if (order.stockReservationStatus !== "reserved") {
        throw createSupplierOrderError(
          409,
          "The equipment stock reservation is no longer active.",
        );
      }

      const previousStatus = order.status;

      await restoreMedicalEquipmentOrderStock({
        order,
        performedBy: user._id,
        reason: "Equipment stock restored after supplier rejection.",
        session,
      });

      await releaseMedicalEquipmentOrderBudget({
        order,
        performedBy: user._id,
        notes: "Hospital procurement budget released after supplier rejection.",
        session,
      });

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          supplier: supplier._id,
          status: "pending",
        },
        {
          $set: {
            status: "rejected",
            rejectionReason: rejectionReason.trim(),
          },
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createSupplierOrderError(
          409,
          "The order changed before it could be rejected. Please try again.",
        );
      }

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: supplier._id,
            performedBy: user._id,
            action: "order-rejected",
            previousStatus,
            newStatus: "rejected",
            previousApprovalStatus: order.approvalStatus,
            newApprovalStatus: order.approvalStatus,
            budget: order.budget,
            amount: order.totalAmount,
            notes: rejectionReason.trim(),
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
