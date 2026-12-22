import mongoose from "mongoose";
import crypto from "crypto";

import { createMedicalEquipmentOrderSchema } from "../schemas.js";

import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalProcurementBudget from "../models/hospitalProcurementBudget.model.js";
import MedicalEquipment from "../models/medicalEquipment.model.js";
import SupplierProfile from "../models/supplierProfile.model.js";
import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";

import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

const createOrderError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const findApplicableBudget = async ({
  hospitalId,
  departmentId,
  now,
  session,
}) => {
  const commonFilter = {
    hospital: hospitalId,
    status: "active",
    periodStart: { $lte: now },
    periodEnd: { $gte: now },
  };

  if (departmentId) {
    const departmentBudget = await HospitalProcurementBudget.findOne({
      ...commonFilter,
      department: departmentId,
    })
      .sort({ periodStart: -1, createdAt: -1 })
      .session(session);

    if (departmentBudget) return departmentBudget;
  }

  return HospitalProcurementBudget.findOne({
    ...commonFilter,
    department: null,
  })
    .sort({ periodStart: -1, createdAt: -1 })
    .session(session);
};

export const createMedicalEquipmentOrder = async ({ user, orderData }) => {
  if (!user?._id) {
    throw createOrderError(
      401,
      "Authenticated user identification is required.",
    );
  }

  const validation = createMedicalEquipmentOrderSchema.safeParse(orderData);

  if (!validation.success) {
    throw createOrderError(
      400,
      "Invalid medical equipment order information.",
      validation.error.flatten(),
    );
  }

  const { departmentId, items, deliveryFee, deliveryAddress, notes } =
    validation.data;

  const orderNumber = `MEO-${Date.now()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  const session = await mongoose.startSession();
  let createdOrder;

  try {
    await session.withTransaction(async () => {
      const access = await getHospitalProcurementAccess({
        user,
        departmentId,
        permission: "canCreateOrders",
      });

      const hospital = await HospitalProfile.findOne({
        _id: access.hospitalId,
        licenseVerificationStatus: "verified",
      }).session(session);

      if (!hospital) {
        throw createOrderError(
          403,
          "Your hospital profile must be verified before placing equipment orders.",
        );
      }

      let department = null;

      if (departmentId) {
        department = await HospitalDepartment.findOne({
          _id: departmentId,
          hospital: hospital._id,
          isActive: true,
        }).session(session);

        if (!department) {
          throw createOrderError(
            404,
            "The selected department was not found, is inactive, or does not belong to your hospital.",
          );
        }
      } else if (!access.isHospitalOwner) {
        throw createOrderError(
          403,
          "Hospital staff must select an authorized department when creating equipment orders.",
        );
      }

      const equipmentIds = items.map((item) => item.equipmentId);

      const equipmentListings = await MedicalEquipment.find({
        _id: { $in: equipmentIds },
        isApproved: true,
        isAvailable: true,
      }).session(session);

      if (equipmentListings.length !== items.length) {
        throw createOrderError(
          404,
          "One or more equipment listings were not found, approved, or available.",
        );
      }

      const supplierIds = [
        ...new Set(
          equipmentListings.map((equipment) => equipment.supplier.toString()),
        ),
      ];

      if (supplierIds.length !== 1) {
        throw createOrderError(
          400,
          "One equipment order can contain items from only one supplier. Create separate orders for different suppliers.",
        );
      }

      const supplierId = supplierIds[0];

      const supplier = await SupplierProfile.findOne({
        _id: supplierId,
        verificationStatus: "verified",
      }).session(session);

      if (!supplier) {
        throw createOrderError(
          403,
          "The selected equipment supplier is not verified.",
        );
      }

      const now = new Date();
      const orderItems = [];
      let subtotal = 0;

      for (const requestedItem of items) {
        const equipment = equipmentListings.find(
          (item) => item._id.toString() === requestedItem.equipmentId,
        );

        if (!equipment) {
          throw createOrderError(
            404,
            `Equipment not found: ${requestedItem.equipmentId}.`,
          );
        }

        if (
          !equipment.isAvailable ||
          equipment.stockQuantity < requestedItem.quantity
        ) {
          throw createOrderError(
            400,
            `Insufficient stock or unavailable equipment: ${equipment.equipmentName}.`,
          );
        }

        if (equipment.currency !== "KES") {
          throw createOrderError(
            400,
            `Unsupported equipment currency for ${equipment.equipmentName}. Hospital procurement budgets currently use KES.`,
          );
        }

        const installationRequired = equipment.requiresInstallation;

        const installationCost = installationRequired
          ? equipment.installationCost
          : 0;

        const unitPrice =
          Math.round((equipment.price + installationCost) * 100) / 100;

        const lineTotal =
          Math.round(unitPrice * requestedItem.quantity * 100) / 100;

        subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

        orderItems.push({
          equipment: equipment._id,
          equipmentName: equipment.equipmentName,
          brand: equipment.brand,
          modelNumber: equipment.modelNumber,
          quantity: requestedItem.quantity,
          unitPrice,
          installationRequired,
          installationCost,
          lineTotal,
        });

        const previousStock = equipment.stockQuantity;
        const newStock = previousStock - requestedItem.quantity;

        const updatedEquipment = await MedicalEquipment.findOneAndUpdate(
          {
            _id: equipment._id,
            supplier: supplierId,
            isApproved: true,
            isAvailable: true,
            stockQuantity: {
              $gte: requestedItem.quantity,
            },
          },
          {
            $inc: {
              stockQuantity: -requestedItem.quantity,
            },
            $set: {
              isAvailable: newStock > 0,
            },
          },
          {
            returnDocument: "after",
            session,
          },
        );

        if (!updatedEquipment) {
          throw createOrderError(
            409,
            `Stock for ${equipment.equipmentName} changed. Please try again.`,
          );
        }
      }

      const totalAmount = Math.round((subtotal + deliveryFee) * 100) / 100;

      const budget = await findApplicableBudget({
        hospitalId: hospital._id,
        departmentId: department?._id || null,
        now,
        session,
      });

      if (!budget) {
        throw createOrderError(
          400,
          "No active procurement budget covers this equipment order. Create an applicable hospital or department budget first.",
        );
      }

      if (budget.currency !== "KES") {
        throw createOrderError(
          400,
          "The applicable hospital procurement budget must use KES.",
        );
      }

      const availableBudget =
        budget.allocatedAmount - budget.reservedAmount - budget.spentAmount;

      if (availableBudget < totalAmount) {
        throw createOrderError(
          400,
          `Insufficient procurement budget. Available: ${availableBudget.toFixed(
            2,
          )} ${budget.currency}; required: ${totalAmount.toFixed(
            2,
          )} ${budget.currency}.`,
        );
      }

      const newReservedAmount = budget.reservedAmount + totalAmount;

      const newBudgetStatus =
        newReservedAmount + budget.spentAmount >= budget.allocatedAmount
          ? "exhausted"
          : "active";

      const reservedBudget = await HospitalProcurementBudget.findOneAndUpdate(
        {
          _id: budget._id,
          status: "active",
          $expr: {
            $gte: [
              {
                $subtract: [
                  "$allocatedAmount",
                  {
                    $add: ["$reservedAmount", "$spentAmount"],
                  },
                ],
              },
              totalAmount,
            ],
          },
        },
        {
          $inc: {
            reservedAmount: totalAmount,
          },
          $set: {
            status: newBudgetStatus,
            updatedBy: user._id,
          },
        },
        {
          returnDocument: "after",
          session,
        },
      );

      if (!reservedBudget) {
        throw createOrderError(
          409,
          "The procurement budget changed or its remaining allocation was reserved by another order. Please try again.",
        );
      }

      const approvalRequired = totalAmount > reservedBudget.approvalThreshold;

      const approvalStatus = approvalRequired ? "pending" : "not-required";

      const [order] = await MedicalEquipmentOrder.create(
        [
          {
            orderNumber,
            hospital: hospital._id,
            department: department?._id || null,
            supplier: supplierId,
            items: orderItems,
            subtotal,
            deliveryFee,
            totalAmount,
            currency: reservedBudget.currency,
            budget: reservedBudget._id,
            budgetReservationStatus: "reserved",
            approvalRequired,
            approvalThreshold: reservedBudget.approvalThreshold,
            approvalStatus,
            status: "pending",
            paymentStatus: "pending",
            deliveryAddress,
            notes,
            createdBy: user._id,
          },
        ],
        { session },
      );

      await MedicalEquipmentOrderAudit.create(
        [
          {
            order: order._id,
            hospital: hospital._id,
            supplier: supplierId,
            performedBy: user._id,
            action: "order-created",
            previousStatus: null,
            newStatus: "pending",
            previousApprovalStatus: null,
            newApprovalStatus: approvalStatus,
            budget: reservedBudget._id,
            amount: totalAmount,
            notes: department
              ? `Medical equipment order created for ${department.departmentName}.`
              : "Hospital medical equipment order created.",
          },
          {
            order: order._id,
            hospital: hospital._id,
            supplier: supplierId,
            performedBy: user._id,
            action: "budget-reserved",
            previousStatus: null,
            newStatus: "pending",
            previousApprovalStatus: null,
            newApprovalStatus: approvalStatus,
            budget: reservedBudget._id,
            amount: totalAmount,
            notes: `Reserved ${totalAmount.toFixed(
              2,
            )} ${reservedBudget.currency} from budget "${reservedBudget.budgetName}".`,
          },
        ],
        { session, ordered: true },
      );

      createdOrder = order;
    });

    await createdOrder.populate([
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

    return createdOrder;
  } catch (error) {
    if (error.code === 11000) {
      throw createOrderError(
        409,
        "A duplicate medical equipment order was detected.",
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
};
