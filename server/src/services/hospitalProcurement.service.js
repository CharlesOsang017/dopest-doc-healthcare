import mongoose from "mongoose";
import crypto from "crypto";
import { createHospitalProcurementOrderSchema } from "../schemas.js";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalProcurementOrder from "../models/hospitalProcurementOrder.model.js";
import HospitalProcurementAudit from "../models/hospitalProcurementAudit.model.js";
import HospitalProcurementBudget from "../models/hospitalProcurementBudget.model.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";
import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

const createProcurementError = (status, message, errors = null) => {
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

  // Prefer a department-specific budget.
  if (departmentId) {
    const departmentBudget = await HospitalProcurementBudget.findOne({
      ...commonFilter,
      department: departmentId,
    })
      .sort({ periodStart: -1, createdAt: -1 })
      .session(session);

    if (departmentBudget) return departmentBudget;
  }

  // Fall back to the hospital-wide budget.
  return HospitalProcurementBudget.findOne({
    ...commonFilter,
    department: null,
  })
    .sort({ periodStart: -1, createdAt: -1 })
    .session(session);
};

export const createHospitalProcurementOrder = async ({ user, orderData }) => {
  if (!user?._id) {
    throw createProcurementError(
      401,
      "Authenticated user identification is required.",
    );
  }

  const validation = createHospitalProcurementOrderSchema.safeParse(orderData);

  if (!validation.success) {
    throw createProcurementError(
      400,
      "Invalid hospital procurement order information.",
      validation.error.flatten(),
    );
  }

  const { pharmacyId, departmentId, items, deliveryAddress, notes } =
    validation.data;

  const orderNumber = `HPO-${Date.now()}-${crypto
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
        throw createProcurementError(
          403,
          "Your hospital profile must be verified before placing procurement orders.",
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
          throw createProcurementError(
            404,
            "The selected department was not found, is inactive, or does not belong to your hospital.",
          );
        }
      } else if (!access.isHospitalOwner) {
        throw createProcurementError(
          403,
          "Hospital staff must select an authorized department when creating procurement orders.",
        );
      }

      const pharmacy = await ChemistProfile.findOne({
        _id: pharmacyId,
        isVerified: true,
        isAcceptingOrders: true,
      }).session(session);

      if (!pharmacy) {
        throw createProcurementError(
          400,
          "The selected pharmacy is not verified or is not accepting orders.",
        );
      }

      const medicineIds = items.map((item) => item.medicineId);

      const medicines = await PharmacyMedicine.find({
        _id: { $in: medicineIds },
        pharmacy: pharmacyId,
      }).session(session);

      if (medicines.length !== items.length) {
        throw createProcurementError(
          404,
          "One or more medicines were not found in the selected pharmacy catalogue.",
        );
      }

      const now = new Date();
      const orderItems = [];
      let subtotal = 0;

      for (const requestedItem of items) {
        const medicine = medicines.find(
          (item) => item._id.toString() === requestedItem.medicineId,
        );

        if (
          !medicine ||
          !medicine.isAvailable ||
          medicine.stockQuantity < requestedItem.quantity
        ) {
          throw createProcurementError(
            400,
            `Insufficient stock or unavailable medicine: ${
              medicine?.medicineName || requestedItem.medicineId
            }.`,
          );
        }

        if (medicine.expiryDate && medicine.expiryDate <= now) {
          throw createProcurementError(
            400,
            `${medicine.medicineName} has expired.`,
          );
        }

        const itemSubtotal =
          Math.round(medicine.price * requestedItem.quantity * 100) / 100;

        subtotal += itemSubtotal;

        orderItems.push({
          medicine: medicine._id,
          medicineName: medicine.medicineName,
          genericName: medicine.genericName,
          brandName: medicine.brandName,
          strength: medicine.strength,
          dosageForm: medicine.dosageForm,
          quantity: requestedItem.quantity,
          unitPrice: medicine.price,
          subtotal: itemSubtotal,
        });

        const previousStock = medicine.stockQuantity;
        const newStock = previousStock - requestedItem.quantity;

        const updatedMedicine = await PharmacyMedicine.findOneAndUpdate(
          {
            _id: medicine._id,
            pharmacy: pharmacyId,
            stockQuantity: { $gte: requestedItem.quantity },
            isAvailable: true,
            $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }],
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
            new: true,
            session,
          },
        );

        if (!updatedMedicine) {
          throw createProcurementError(
            409,
            `Stock for ${medicine.medicineName} changed. Please try again.`,
          );
        }

        await PharmacyInventoryMovement.create(
          [
            {
              pharmacy: pharmacyId,
              medicine: medicine._id,
              performedBy: user._id,
              movementType: "stock-out",
              quantity: requestedItem.quantity,
              previousStock,
              newStock,
              reason: "Medicine reserved for a hospital procurement order.",
              reference: orderNumber,
            },
          ],
          { session },
        );
      }

      const deliveryFee = 0;
      const totalAmount = Math.round((subtotal + deliveryFee) * 100) / 100;

      // Find the applicable hospital procurement budget.
      const budget = await findApplicableBudget({
        hospitalId: hospital._id,
        departmentId: department?._id || null,
        now,
        session,
      });

      if (!budget) {
        throw createProcurementError(
          400,
          "No active procurement budget covers this order. Create an applicable hospital or department budget first.",
        );
      }

      const availableBudget =
        budget.allocatedAmount - budget.reservedAmount - budget.spentAmount;

      if (availableBudget < totalAmount) {
        throw createProcurementError(
          400,
          `Insufficient procurement budget. Available: ${availableBudget.toFixed(
            2,
          )} ${budget.currency}; required: ${totalAmount.toFixed(2)} ${budget.currency}.`,
        );
      }

      // Atomically reserve funds to prevent concurrent overspending.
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
                  { $add: ["$reservedAmount", "$spentAmount"] },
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
          },
        },
        {
          new: true,
          session,
        },
      );

      if (!reservedBudget) {
        throw createProcurementError(
          409,
          "The procurement budget changed or its remaining allocation was reserved by another order. Please try again.",
        );
      }

      const approvalRequired = totalAmount > reservedBudget.approvalThreshold;

      const approvalStatus = approvalRequired ? "pending" : "not-required";

      const [order] = await HospitalProcurementOrder.create(
        [
          {
            orderNumber,
            hospital: hospital._id,
            department: department?._id || null,
            pharmacy: pharmacyId,
            items: orderItems,
            subtotal,
            deliveryFee,
            totalAmount,
            currency: "KES",
            budget: reservedBudget._id,
            approvalRequired,
            approvalThreshold: reservedBudget.approvalThreshold,
            approvalStatus,
            status: "pending",
            paymentStatus: "pending",
            deliveryAddress,
            notes,
          },
        ],
        { session },
      );

      await HospitalProcurementAudit.create(
        [
          {
            order: order._id,
            performedBy: user._id,
            action: "created",
            previousStatus: null,
            newStatus: "pending",
            notes: department
              ? `Procurement order created for ${department.departmentName}.`
              : "Hospital procurement order created successfully.",
          },
        ],
        { session },
      );

      await HospitalProcurementAudit.create(
        [
          {
            order: order._id,
            performedBy: user._id,
            action: "budget-reserved",
            previousStatus: null,
            newStatus: "pending",
            previousApprovalStatus: null,
            newApprovalStatus: approvalStatus,
            budget: reservedBudget._id,
            amount: totalAmount,
            notes: `Reserved ${totalAmount.toFixed(2)} ${reservedBudget.currency} from budget "${reservedBudget.budgetName}".`,
          },
        ],
        { session },
      );

      if (approvalRequired) {
        await HospitalProcurementAudit.create(
          [
            {
              order: order._id,
              performedBy: user._id,
              action: "approval-requested",
              previousStatus: null,
              newStatus: "pending",
              previousApprovalStatus: null,
              newApprovalStatus: "pending",
              budget: reservedBudget._id,
              amount: totalAmount,
              notes: `Order exceeds the approval threshold of ${reservedBudget.approvalThreshold.toFixed(
                2,
              )} ${reservedBudget.currency} and requires hospital approval.`,
            },
          ],
          { session },
        );
      }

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
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "budget",
        select:
          "budgetName allocatedAmount reservedAmount spentAmount currency approvalThreshold",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName brandName strength dosageForm image",
      },
    ]);

    return createdOrder;
  } catch (error) {
    if (error.code === 11000) {
      throw createProcurementError(
        409,
        "A duplicate hospital procurement order was detected.",
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
};
