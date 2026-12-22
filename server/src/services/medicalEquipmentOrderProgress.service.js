import mongoose from "mongoose";

import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";

import { updateMedicalEquipmentOrderProgressSchema } from "../schemas.js";

import { spendMedicalEquipmentOrderBudget } from "./medicalEquipmentOrderAccounting.service.js";

import { default as SupplierProfile } from "../models/supplierProfile.model.js";

const createProgressError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const getVerifiedSupplier = async (user, session) => {
  if (!user?._id || user.role !== "supplier") {
    throw createProgressError(
      403,
      "Only authenticated suppliers can update equipment order progress.",
    );
  }

  const supplier = await SupplierProfile.findOne({
    user: user._id,
    verificationStatus: "verified",
  }).session(session);

  if (!supplier) {
    throw createProgressError(403, "A verified supplier profile is required.");
  }

  return supplier;
};

const allowedTransitions = {
  accepted: "processing",
  processing: "ready-for-dispatch",
  "ready-for-dispatch": "dispatched",
  dispatched: "delivered",
};

export const updateMedicalEquipmentOrderProgress = async ({
  user,
  orderId,
  progressData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createProgressError(400, "Invalid medical equipment order ID.");
  }

  const validation =
    updateMedicalEquipmentOrderProgressSchema.safeParse(progressData);

  if (!validation.success) {
    throw createProgressError(
      400,
      "Invalid equipment order progress information.",
      validation.error.flatten(),
    );
  }

  const { status, trackingNumber, trackingNotes } = validation.data;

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
        throw createProgressError(404, "Medical equipment order not found.");
      }

      const expectedStatus = allowedTransitions[order.status];

      if (!expectedStatus || status !== expectedStatus) {
        throw createProgressError(
          400,
          `Invalid order transition. Current status "${order.status}" can only move to "${expectedStatus || "no further status"}".`,
        );
      }

      if (
        status === "dispatched" &&
        !trackingNumber?.trim() &&
        !order.trackingNumber
      ) {
        throw createProgressError(
          400,
          "A tracking number is required before dispatch.",
        );
      }

      if (status === "delivered" && !order.trackingNumber) {
        throw createProgressError(
          400,
          "The order must have a tracking number before it can be marked as delivered.",
        );
      }

      if (
        status === "delivered" &&
        order.stockReservationStatus !== "reserved"
      ) {
        throw createProgressError(
          409,
          "The equipment order stock reservation is not in the expected state.",
        );
      }

      const previousStatus = order.status;
      const update = {
        status,
      };

      if (trackingNumber !== undefined) {
        update.trackingNumber = trackingNumber.trim();
      }

      if (trackingNotes !== undefined) {
        update.trackingNotes = trackingNotes.trim();
      }

      if (status === "dispatched") {
        update.dispatchedAt = new Date();
      }

      if (status === "delivered") {
        update.deliveredAt = new Date();
      }

      const result = await MedicalEquipmentOrder.updateOne(
        {
          _id: order._id,
          supplier: supplier._id,
          status: previousStatus,
        },
        {
          $set: update,
        },
        { session },
      );

      if (result.modifiedCount !== 1) {
        throw createProgressError(
          409,
          "The order status changed before this update. Refresh and try again.",
        );
      }

      if (status === "delivered") {
        await spendMedicalEquipmentOrderBudget({
          order,
          performedBy: user._id,
          session,
        });
      }

      const actionByStatus = {
        processing: "order-processing",
        "ready-for-dispatch": "order-ready-for-dispatch",
        dispatched: "order-dispatched",
        delivered: "order-delivered",
      };

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: order.hospital,
            supplier: supplier._id,
            performedBy: user._id,
            action: actionByStatus[status],
            previousStatus,
            newStatus: status,
            previousApprovalStatus: order.approvalStatus,
            newApprovalStatus: order.approvalStatus,
            budget: order.budget,
            amount: order.totalAmount,
            notes:
              trackingNotes?.trim() ||
              `Medical equipment order status changed from ${previousStatus} to ${status}.`,
            metadata: {
              trackingNumber:
                trackingNumber?.trim() || order.trackingNumber || "",
            },
          },
        ],
        { session },
      );

      updatedOrder = await MedicalEquipmentOrder.findById(order._id).session(
        session,
      );
    });

    await updatedOrder.populate([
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

    return updatedOrder;
  } finally {
    await session.endSession();
  }
};
