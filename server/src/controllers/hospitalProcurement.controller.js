import mongoose from "mongoose";
import crypto from "crypto";
import { z } from "zod";

import HospitalProfile from "../models/hospitalProfile.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import HospitalProcurementOrder from "../models/hospitalProcurementOrder.model.js";
import HospitalProcurementAudit from "../models/hospitalProcurementAudit.model.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";

import { createHospitalProcurementOrder } from "../services/hospitalProcurement.service.js";
import { getHospitalProcurementAnalytics } from "../services/hospitalProcurementAnalytics.service.js";
import { getHospitalProcurementAccess } from "../services/hospitalProcurementAccess.service.js";

import {
  releaseHospitalProcurementBudgetReservation,
  spendHospitalProcurementBudgetReservation,
} from "../services/hospitalProcurementBudgetAccounting.service.js";

import { notifyUser } from "../services/notificationDispatcher.service.js";

const createProcurementError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const getDocumentId = (document) => {
  if (!document) return null;

  return document._id || document;
};

const notifyHospitalProcurementUser = async ({
  hospitalId,
  event,
  subject,
  message,
}) => {
  try {
    const hospital = await HospitalProfile.findById(hospitalId)
      .select("user hospitalName")
      .lean();

    if (!hospital?.user) {
      console.error(
        "Hospital procurement notification skipped: hospital account not found.",
        { hospitalId, event },
      );
      return;
    }

    await notifyUser({
      userId: hospital.user,
      event,
      subject: `${subject} - Dopest Doc Healthcare`,
      message,
      smsMessage: message,
    });
  } catch (error) {
    console.error("Hospital procurement notification error:", {
      event,
      hospitalId,
      message: error.message,
    });
  }
};

const notifyProcurementPharmacy = async ({
  pharmacyId,
  event,
  subject,
  message,
}) => {
  try {
    const pharmacy = await ChemistProfile.findById(pharmacyId)
      .select("user pharmacyName")
      .lean();

    if (!pharmacy?.user) {
      console.error(
        "Hospital procurement notification skipped: pharmacy account not found.",
        { pharmacyId, event },
      );
      return;
    }

    await notifyUser({
      userId: pharmacy.user,
      event,
      subject: `${subject} - Dopest Doc Healthcare`,
      message,
      smsMessage: message,
    });
  } catch (error) {
    console.error("Pharmacy procurement notification error:", {
      event,
      pharmacyId,
      message: error.message,
    });
  }
};

const restoreHospitalProcurementStock = async ({
  order,
  performedBy,
  reason,
  session,
}) => {
  for (const item of order.items) {
    const medicine = await PharmacyMedicine.findOne({
      _id: item.medicine,
      pharmacy: order.pharmacy,
    }).session(session);

    if (!medicine) {
      throw new Error(
        `Medicine ${item.medicineName} could not be found while restoring stock.`,
      );
    }

    const previousStock = medicine.stockQuantity;
    const newStock = previousStock + item.quantity;

    const isNotExpired =
      !medicine.expiryDate || medicine.expiryDate > new Date();

    const updatedMedicine = await PharmacyMedicine.findOneAndUpdate(
      {
        _id: medicine._id,
        pharmacy: order.pharmacy,
        stockQuantity: previousStock,
      },
      {
        $inc: {
          stockQuantity: item.quantity,
        },
        $set: {
          isAvailable: isNotExpired && newStock > 0,
        },
      },
      {
        new: true,
        runValidators: true,
        session,
      },
    );

    if (!updatedMedicine) {
      throw new Error(`Failed to restore stock for ${item.medicineName}.`);
    }

    await PharmacyInventoryMovement.create(
      [
        {
          pharmacy: order.pharmacy,
          medicine: medicine._id,
          performedBy,
          movementType: "return",
          quantity: item.quantity,
          previousStock,
          newStock,
          reason,
          reference: order.orderNumber,
        },
      ],
      { session },
    );
  }
};

const isHospital = (req, res) => {
  if (req.user.role !== "hospital") {
    res.status(403).json({
      success: false,
      message: "Only hospitals can perform this action.",
    });
    return false;
  }

  return true;
};

const isChemist = (req, res) => {
  if (req.user.role !== "chemist") {
    res.status(403).json({
      success: false,
      message: "Only pharmacies can perform this action.",
    });
    return false;
  }

  return true;
};

// 1. New procurement order received -> Pharmacy

export const createHospitalProcurementOrderController = async (req, res) => {
  try {
    const order = await createHospitalProcurementOrder({
      user: req.user,
      orderData: req.body,
    });

    await notifyProcurementPharmacy({
      pharmacyId: getDocumentId(order.pharmacy),
      event: "hospital-procurement-order-created",
      subject: "New hospital procurement order",
      message: `You have received a new procurement order ${order.orderNumber} from ${order.hospital?.hospitalName || "a hospital"}. Please review the order in your pharmacy dashboard.`,
    });

    return res.status(201).json({
      success: true,
      message: "Hospital procurement order created successfully.",
      order,
    });
  } catch (error) {
    console.error("Create hospital procurement order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to create procurement order.",
      errors: error.errors || undefined,
    });
  }
};

export const getMyHospitalProcurementOrders = async (req, res) => {
  try {
    const access = await getHospitalProcurementAccess({
      user: req.user,
      permission: "canViewOrders",
    });

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter = {
      hospital: access.hospitalId,
    };

    if (!access.isHospitalOwner) {
      filter.department = { $in: access.departmentIds };
    }

    if (req.query.status) {
      filter.status = req.query.status;
    }

    const [orders, total] = await Promise.all([
      HospitalProcurementOrder.find(filter)
        .populate("department", "departmentName departmentCode")
        .populate("pharmacy", "pharmacyName phone email address")
        .populate(
          "items.medicine",
          "medicineName genericName brandName strength dosageForm image",
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),

      HospitalProcurementOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: orders.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      orders,
    });
  } catch (error) {
    console.error("Get hospital procurement orders error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message:
        error.message || "Failed to retrieve hospital procurement orders.",
    });
  }
};

export const getIncomingHospitalProcurementOrders = async (req, res) => {
  try {
    if (!isChemist(req, res)) return;

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
    }).select("_id");

    if (!pharmacy) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy profile not found.",
      });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter = { pharmacy: pharmacy._id };

    if (req.query.status) {
      filter.status = req.query.status;
    }

    const [orders, total] = await Promise.all([
      HospitalProcurementOrder.find(filter)
        .populate(
          "hospital",
          "hospitalName registrationNumber phone email address",
        )
        .populate(
          "items.medicine",
          "medicineName genericName brandName strength dosageForm image",
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),

      HospitalProcurementOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: orders.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      orders,
    });
  } catch (error) {
    console.error("Get incoming hospital procurement orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve incoming procurement orders.",
    });
  }
};

// 2. Procurement order accepted -> Hospital

export const acceptHospitalProcurementOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (!isChemist(req, res)) return;

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    }).select("_id");

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let updatedOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await HospitalProcurementOrder.findOneAndUpdate(
        {
          _id: orderId,
          pharmacy: pharmacy._id,
          status: "pending",
          approvalStatus: { $in: ["not-required", "approved"] },
        },
        {
          $set: {
            status: "accepted",
            acceptedAt: new Date(),
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!order) {
        const existingOrder = await HospitalProcurementOrder.findOne({
          _id: orderId,
          pharmacy: pharmacy._id,
        }).session(session);

        if (!existingOrder) {
          failure = {
            status: 404,
            message: "Hospital procurement order not found.",
          };
        } else if (
          ["pending", "rejected"].includes(existingOrder.approvalStatus)
        ) {
          failure = {
            status: 403,
            message:
              "This procurement order requires hospital approval before the pharmacy can accept it.",
          };
        } else {
          failure = {
            status: 400,
            message: "Only pending procurement orders can be accepted.",
          };
        }

        return;
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "accepted",
            previousStatus: "pending",
            newStatus: "accepted",
            notes: "Hospital procurement order accepted.",
          },
        ],
        { session },
      );

      updatedOrder = order;
    });

    if (failure) {
      return res.status(failure.status).json({
        success: false,
        message: failure.message,
      });
    }

    await updatedOrder.populate([
      {
        path: "hospital",
        select: "hospitalName registrationNumber phone email address",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName brandName strength dosageForm image",
      },
    ]);

    await notifyHospitalProcurementUser({
      hospitalId: getDocumentId(updatedOrder.hospital),
      event: "hospital-procurement-order-accepted",
      subject: "Procurement order accepted",
      message: `Your procurement order ${updatedOrder.orderNumber} has been accepted by ${updatedOrder.pharmacy?.pharmacyName || "the pharmacy"}.`,
    });

    return res.status(200).json({
      success: true,
      message: "Hospital procurement order accepted successfully.",
      order: updatedOrder,
    });
  } catch (error) {
    console.error("Accept hospital procurement order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to accept procurement order.",
    });
  } finally {
    await session.endSession();
  }
};

// 3. Procurement order rejected -> Hospital

export const rejectHospitalProcurementOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (!isChemist(req, res)) return;

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    const validation = z
      .object({
        rejectionReason: z.string().trim().min(3).max(1000),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid rejection information.",
        errors: validation.error.flatten(),
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    }).select("_id");

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let rejectedOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await HospitalProcurementOrder.findOne({
        _id: orderId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!order) {
        failure = {
          status: 404,
          message: "Hospital procurement order not found.",
        };
        return;
      }

      if (order.status !== "pending") {
        failure = {
          status: 400,
          message: "Only pending procurement orders can be rejected.",
        };
        return;
      }

      if (order.approvalStatus === "pending") {
        failure = {
          status: 403,
          message:
            "This procurement order is awaiting hospital approval and cannot be rejected by the pharmacy.",
        };
        return;
      }

      await restoreHospitalProcurementStock({
        order,
        performedBy: req.user._id,
        reason: "Stock restored after hospital procurement order rejection.",
        session,
      });

      await releaseHospitalProcurementBudgetReservation({
        order,
        performedBy: req.user._id,
        notes: "Budget reservation released after pharmacy rejection.",
        session,
      });

      const updatedOrder = await HospitalProcurementOrder.findOneAndUpdate(
        {
          _id: order._id,
          pharmacy: pharmacy._id,
          status: "pending",
        },
        {
          $set: {
            status: "rejected",
            rejectionReason: validation.data.rejectionReason,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        throw createProcurementError(
          409,
          "The procurement order status changed. Please try again.",
        );
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: updatedOrder._id,
            performedBy: req.user._id,
            action: "rejected",
            previousStatus: "pending",
            newStatus: "rejected",
            notes: validation.data.rejectionReason,
          },
        ],
        { session },
      );

      rejectedOrder = updatedOrder;
    });

    if (failure) {
      return res.status(failure.status).json({
        success: false,
        message: failure.message,
      });
    }

    await rejectedOrder.populate([
      {
        path: "hospital",
        select: "hospitalName registrationNumber phone email address",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName brandName strength dosageForm image",
      },
    ]);

    await notifyHospitalProcurementUser({
      hospitalId: getDocumentId(rejectedOrder.hospital),
      event: "hospital-procurement-order-rejected",
      subject: "Procurement order rejected",
      message: `Your procurement order ${rejectedOrder.orderNumber} was rejected by ${rejectedOrder.pharmacy?.pharmacyName || "the pharmacy"}. Reason: ${validation.data.rejectionReason}`,
    });

    return res.status(200).json({
      success: true,
      message:
        "Hospital procurement order rejected successfully. Reserved stock has been restored.",
      order: rejectedOrder,
    });
  } catch (error) {
    console.error("Reject hospital procurement order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to reject procurement order.",
    });
  } finally {
    await session.endSession();
  }
};

// 4 and 5. Dispatched and delivered -> Hospital

export const updateHospitalProcurementProgress = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (!isChemist(req, res)) return;

    const validation = z
      .object({
        status: z.enum([
          "processing",
          "ready-for-dispatch",
          "dispatched",
          "delivered",
        ]),
        courierName: z.string().trim().max(100).optional().default(""),
        courierTrackingNumber: z
          .string()
          .trim()
          .max(200)
          .optional()
          .default(""),
        trackingUrl: z.string().trim().max(1000).optional().default(""),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid procurement progress information.",
        errors: validation.error.flatten(),
      });
    }

    const { status, courierName, courierTrackingNumber, trackingUrl } =
      validation.data;

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    if (trackingUrl) {
      try {
        const parsedUrl = new URL(trackingUrl);

        if (
          parsedUrl.protocol !== "https:" ||
          parsedUrl.username ||
          parsedUrl.password
        ) {
          return res.status(400).json({
            success: false,
            message: "Tracking URL must be a valid HTTPS URL.",
          });
        }
      } catch {
        return res.status(400).json({
          success: false,
          message: "Invalid courier tracking URL.",
        });
      }
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    }).select("_id");

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let updatedOrder;

    await session.withTransaction(async () => {
      const order = await HospitalProcurementOrder.findOne({
        _id: orderId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!order) {
        throw createProcurementError(
          404,
          "Hospital procurement order not found.",
        );
      }

      const previousStatus = order.status;

      const allowedTransitions = {
        accepted: ["processing"],
        processing: ["ready-for-dispatch"],
        "ready-for-dispatch": ["dispatched"],
        dispatched: ["delivered"],
      };

      if (!allowedTransitions[previousStatus]?.includes(status)) {
        throw createProcurementError(
          400,
          `Cannot change procurement order status from ${previousStatus} to ${status}.`,
        );
      }

      const updateFields = { status };

      let auditNotes = `Procurement order status changed from ${previousStatus} to ${status}.`;

      if (status === "dispatched") {
        if (!courierName) {
          throw createProcurementError(
            400,
            "Courier name is required before dispatch.",
          );
        }

        if (!order.trackingNumber) {
          order.trackingNumber = `HPO-TRK-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        }

        updateFields.trackingNumber = order.trackingNumber;
        updateFields.courierName = courierName;
        updateFields.courierTrackingNumber = courierTrackingNumber;
        updateFields.trackingUrl = trackingUrl;
        updateFields.dispatchedAt = new Date();

        auditNotes += ` Tracking number: ${order.trackingNumber}.`;
      }

      if (status === "delivered") {
        if (!order.trackingNumber) {
          throw createProcurementError(
            400,
            "A tracking number is required before delivery can be confirmed.",
          );
        }

        updateFields.deliveredAt = new Date();
      }

      const updated = await HospitalProcurementOrder.findOneAndUpdate(
        {
          _id: order._id,
          pharmacy: pharmacy._id,
          status: previousStatus,
        },
        {
          $set: updateFields,
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updated) {
        throw createProcurementError(
          409,
          "The procurement order was modified by another request. Please try again.",
        );
      }

      if (status === "delivered" && order.budget) {
        await spendHospitalProcurementBudgetReservation({
          order,
          performedBy: req.user._id,
          session,
        });

        updated.budgetReservationStatus = "spent";
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: updated._id,
            performedBy: req.user._id,
            action: status,
            previousStatus,
            newStatus: status,
            notes: auditNotes,
          },
        ],
        { session },
      );

      updatedOrder = updated;
    });

    await updatedOrder.populate([
      {
        path: "hospital",
        select: "hospitalName registrationNumber phone email address",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName brandName strength dosageForm image",
      },
    ]);

    if (status === "dispatched") {
      await notifyHospitalProcurementUser({
        hospitalId: getDocumentId(updatedOrder.hospital),
        event: "hospital-procurement-order-dispatched",
        subject: "Procurement order dispatched",
        message: `Your procurement order ${updatedOrder.orderNumber} has been dispatched by ${updatedOrder.pharmacy?.pharmacyName || "the pharmacy"}. Courier: ${updatedOrder.courierName || "Not specified"}. Tracking number: ${updatedOrder.trackingNumber || "Not available"}.`,
      });
    }

    if (status === "delivered") {
      await notifyHospitalProcurementUser({
        hospitalId: getDocumentId(updatedOrder.hospital),
        event: "hospital-procurement-order-delivered",
        subject: "Procurement order delivered",
        message: `Your procurement order ${updatedOrder.orderNumber} has been marked as delivered by ${updatedOrder.pharmacy?.pharmacyName || "the pharmacy"}.`,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Hospital procurement progress updated successfully.",
      order: updatedOrder,
    });
  } catch (error) {
    console.error("Update hospital procurement progress error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to update procurement progress.",
    });
  } finally {
    await session.endSession();
  }
};

// 6. Procurement order cancelled -> Pharmacy

export const cancelHospitalProcurementOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    const validation = z
      .object({
        cancellationReason: z.string().trim().min(3).max(1000),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid cancellation information.",
        errors: validation.error.flatten(),
      });
    }

    const access = await getHospitalProcurementAccess({
      user: req.user,
      permission: "canCreateOrders",
    });

    let cancelledOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const orderFilter = {
        _id: orderId,
        hospital: access.hospitalId,
      };

      if (!access.isHospitalOwner) {
        orderFilter.department = {
          $in: access.departmentIds,
        };
      }

      const order =
        await HospitalProcurementOrder.findOne(orderFilter).session(session);

      if (!order) {
        failure = {
          status: 404,
          message: "Hospital procurement order not found.",
        };
        return;
      }

      if (order.status !== "pending") {
        failure = {
          status: 400,
          message: "Only pending procurement orders can be cancelled.",
        };
        return;
      }

      await restoreHospitalProcurementStock({
        order,
        performedBy: req.user._id,
        reason: "Stock restored after hospital procurement order cancellation.",
        session,
      });

      await releaseHospitalProcurementBudgetReservation({
        order,
        performedBy: req.user._id,
        notes: "Budget reservation released after hospital cancellation.",
        session,
      });

      const updateFilter = {
        _id: order._id,
        hospital: access.hospitalId,
        status: "pending",
      };

      if (!access.isHospitalOwner) {
        updateFilter.department = {
          $in: access.departmentIds,
        };
      }

      const updatedOrder = await HospitalProcurementOrder.findOneAndUpdate(
        updateFilter,
        {
          $set: {
            status: "cancelled",
            cancellationReason: validation.data.cancellationReason,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        throw createProcurementError(
          409,
          "The procurement order status changed. Please try again.",
        );
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: updatedOrder._id,
            performedBy: req.user._id,
            action: "cancelled",
            previousStatus: "pending",
            newStatus: "cancelled",
            notes: validation.data.cancellationReason,
          },
        ],
        { session },
      );

      cancelledOrder = updatedOrder;
    });

    if (failure) {
      return res.status(failure.status).json({
        success: false,
        message: failure.message,
      });
    }

    await notifyProcurementPharmacy({
      pharmacyId: getDocumentId(cancelledOrder.pharmacy),
      event: "hospital-procurement-order-cancelled",
      subject: "Hospital procurement order cancelled",
      message: `Hospital procurement order ${cancelledOrder.orderNumber} has been cancelled by the hospital. Reason: ${validation.data.cancellationReason}`,
    });

    return res.status(200).json({
      success: true,
      message: "Hospital procurement order cancelled successfully.",
      order: cancelledOrder,
    });
  } catch (error) {
    console.error("Cancel hospital procurement order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to cancel procurement order.",
    });
  } finally {
    await session.endSession();
  }
};

export const getHospitalProcurementOrderDetails = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    let filter = { _id: orderId };

    if (["hospital", "staff"].includes(req.user.role)) {
      const access = await getHospitalProcurementAccess({
        user: req.user,
        permission: "canViewOrders",
      });

      filter.hospital = access.hospitalId;

      if (!access.isHospitalOwner) {
        filter.department = { $in: access.departmentIds };
      }
    } else if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
      }).select("_id");

      if (!pharmacy) {
        return res.status(404).json({
          success: false,
          message: "Pharmacy profile not found.",
        });
      }

      filter.pharmacy = pharmacy._id;
    } else {
      return res.status(403).json({
        success: false,
        message: "Only hospitals and pharmacies can view procurement orders.",
      });
    }

    const order = await HospitalProcurementOrder.findOne(filter)
      .populate(
        "hospital",
        "hospitalName registrationNumber phone email address",
      )
      .populate("department", "departmentName departmentCode")
      .populate("pharmacy", "pharmacyName phone email address")
      .populate(
        "items.medicine",
        "medicineName genericName brandName strength dosageForm image",
      );

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Hospital procurement order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get hospital procurement order details error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to retrieve procurement order details.",
    });
  }
};

export const getHospitalProcurementAuditHistory = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    let filter = { _id: orderId };

    if (["hospital", "staff"].includes(req.user.role)) {
      const access = await getHospitalProcurementAccess({
        user: req.user,
        permission: "canViewOrders",
      });

      filter.hospital = access.hospitalId;

      if (!access.isHospitalOwner) {
        filter.department = { $in: access.departmentIds };
      }
    } else if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
      }).select("_id");

      if (!pharmacy) {
        return res.status(404).json({
          success: false,
          message: "Pharmacy profile not found.",
        });
      }

      filter.pharmacy = pharmacy._id;
    } else {
      return res.status(403).json({
        success: false,
        message:
          "Only hospitals and pharmacies can view procurement audit history.",
      });
    }

    const order = await HospitalProcurementOrder.findOne(filter).select("_id");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Hospital procurement order not found.",
      });
    }

    const history = await HospitalProcurementAudit.find({
      order: order._id,
    })
      .populate("performedBy", "firstName lastName email role")
      .sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: history.length,
      history,
    });
  } catch (error) {
    console.error("Get hospital procurement audit history error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to retrieve procurement audit history.",
    });
  }
};

export const getHospitalProcurementAnalyticsReport = async (req, res) => {
  try {
    if (req.user.role !== "hospital") {
      return res.status(403).json({
        success: false,
        message: "Only hospitals can view procurement analytics.",
      });
    }

    const { startDate, endDate } = req.query;

    const isValidDate = (value) =>
      !Number.isNaN(Date.parse(value)) &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      new Date(value).toISOString().slice(0, 10) === value;

    if (startDate && !isValidDate(startDate)) {
      return res.status(400).json({
        success: false,
        message: "Invalid startDate. Use YYYY-MM-DD.",
      });
    }

    if (endDate && !isValidDate(endDate)) {
      return res.status(400).json({
        success: false,
        message: "Invalid endDate. Use YYYY-MM-DD.",
      });
    }

    if (startDate && endDate && startDate > endDate) {
      return res.status(400).json({
        success: false,
        message: "startDate cannot be later than endDate.",
      });
    }

    const analytics = await getHospitalProcurementAnalytics({
      hospitalUserId: req.user._id,
      startDate,
      endDate,
    });

    return res.status(200).json({
      success: true,
      analytics,
    });
  } catch (error) {
    console.error("Hospital procurement analytics error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to retrieve procurement analytics.",
    });
  }
};

// 7. Hospital approval granted -> Pharmacy

export const approveHospitalProcurementOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    const validation = z
      .object({
        approvalNotes: z.string().trim().max(1000).optional().default(""),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid approval information.",
        errors: validation.error.flatten(),
      });
    }

    const access = await getHospitalProcurementAccess({
      user: req.user,
      permission: "canApproveOrders",
    });

    const orderFilter = {
      _id: orderId,
      hospital: access.hospitalId,
    };

    if (!access.isHospitalOwner) {
      orderFilter.department = { $in: access.departmentIds };
    }

    let approvedOrder;

    await session.withTransaction(async () => {
      const order = await HospitalProcurementOrder.findOneAndUpdate(
        {
          ...orderFilter,
          status: "pending",
          approvalStatus: "pending",
        },
        {
          $set: {
            approvalStatus: "approved",
            approvedBy: req.user._id,
            approvedAt: new Date(),
            approvalNotes: validation.data.approvalNotes,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!order) {
        const existingOrder =
          await HospitalProcurementOrder.findOne(orderFilter).session(session);

        if (!existingOrder) {
          throw createProcurementError(
            404,
            "Hospital procurement order not found.",
          );
        }

        throw createProcurementError(
          400,
          "Only pending orders awaiting approval can be approved.",
        );
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "approval-approved",
            previousStatus: "pending",
            newStatus: "pending",
            previousApprovalStatus: "pending",
            newApprovalStatus: "approved",
            budget: order.budget,
            amount: order.totalAmount,
            notes:
              validation.data.approvalNotes ||
              "Hospital procurement order approved.",
          },
        ],
        { session },
      );

      approvedOrder = order;
    });

    await notifyProcurementPharmacy({
      pharmacyId: getDocumentId(approvedOrder.pharmacy),
      event: "hospital-procurement-approval-granted",
      subject: "Procurement order approved by hospital",
      message: `Hospital procurement order ${approvedOrder.orderNumber} has been approved by the hospital. You can now review and accept the order.`,
    });

    return res.status(200).json({
      success: true,
      message:
        "Procurement order approved successfully. The pharmacy can now accept it.",
      order: approvedOrder,
    });
  } catch (error) {
    console.error("Approve hospital procurement order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to approve procurement order.",
    });
  } finally {
    await session.endSession();
  }
};

// 8. Hospital approval rejected -> Pharmacy

export const rejectHospitalProcurementApproval = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital procurement order ID.",
      });
    }

    const validation = z
      .object({
        rejectionReason: z.string().trim().min(3).max(1000),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid approval rejection information.",
        errors: validation.error.flatten(),
      });
    }

    const access = await getHospitalProcurementAccess({
      user: req.user,
      permission: "canApproveOrders",
    });

    const orderFilter = {
      _id: orderId,
      hospital: access.hospitalId,
    };

    if (!access.isHospitalOwner) {
      orderFilter.department = { $in: access.departmentIds };
    }

    let rejectedOrder;

    await session.withTransaction(async () => {
      const order = await HospitalProcurementOrder.findOne({
        ...orderFilter,
        status: "pending",
        approvalStatus: "pending",
      }).session(session);

      if (!order) {
        const existingOrder =
          await HospitalProcurementOrder.findOne(orderFilter).session(session);

        if (!existingOrder) {
          throw createProcurementError(
            404,
            "Hospital procurement order not found.",
          );
        }

        throw createProcurementError(
          400,
          "Only pending orders awaiting approval can be rejected.",
        );
      }

      await restoreHospitalProcurementStock({
        order,
        performedBy: req.user._id,
        reason: "Stock restored after hospital rejected procurement approval.",
        session,
      });

      await releaseHospitalProcurementBudgetReservation({
        order,
        performedBy: req.user._id,
        notes: "Budget reservation released after hospital approval rejection.",
        session,
      });

      const updatedOrder = await HospitalProcurementOrder.findOneAndUpdate(
        {
          _id: order._id,
          hospital: access.hospitalId,
          status: "pending",
          approvalStatus: "pending",
        },
        {
          $set: {
            status: "cancelled",
            approvalStatus: "rejected",
            approvalRejectionReason: validation.data.rejectionReason,
            cancellationReason: `Hospital approval rejected: ${validation.data.rejectionReason}`,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        throw createProcurementError(
          409,
          "The procurement order changed. Please try again.",
        );
      }

      await HospitalProcurementAudit.create(
        [
          {
            order: updatedOrder._id,
            performedBy: req.user._id,
            action: "approval-rejected",
            previousStatus: "pending",
            newStatus: "cancelled",
            previousApprovalStatus: "pending",
            newApprovalStatus: "rejected",
            budget: updatedOrder.budget,
            amount: updatedOrder.totalAmount,
            notes: validation.data.rejectionReason,
          },
        ],
        { session },
      );

      rejectedOrder = updatedOrder;
    });

    await notifyProcurementPharmacy({
      pharmacyId: getDocumentId(rejectedOrder.pharmacy),
      event: "hospital-procurement-approval-rejected",
      subject: "Procurement approval rejected",
      message: `Hospital procurement order ${rejectedOrder.orderNumber} was not approved by the hospital. Reason: ${validation.data.rejectionReason}. Reserved stock has been restored.`,
    });

    return res.status(200).json({
      success: true,
      message:
        "Procurement approval rejected. Reserved pharmacy stock and hospital budget have been restored.",
      order: rejectedOrder,
    });
  } catch (error) {
    console.error("Reject hospital procurement approval error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to reject procurement approval.",
    });
  } finally {
    await session.endSession();
  }
};
