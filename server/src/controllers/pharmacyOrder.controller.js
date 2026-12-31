import mongoose from "mongoose";
import crypto from "crypto";
import { z } from "zod";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";
import PharmacyOrderAudit from "../models/pharmacyOrderAudit.model.js";
import Prescription from "../models/prescription.model.js";
import { createPharmacyOrderForPatient } from "../services/pharmacyOrder.service.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";
import User from "../models/user.model.js";
import { initiatePharmacyPaymentForPatient } from "../services/pharmacyPayment.service.js";

const createOrderError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const createPharmacyOrder = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can place pharmacy orders.",
      });
    }

    const order = await createPharmacyOrderForPatient({
      patientId: req.user._id,
      orderData: req.body,
    });

    if (order.pharmacy?.user) {
      void notifyUser({
        userId: order.pharmacy.user,
        event: "pharmacy-order-created",
        subject: "New Pharmacy Order - Dopest Doc Healthcare",
        message: `A new pharmacy order ${order.orderNumber} has been placed. Please log in to your Dopest Doc Healthcare account to review it.`,
        smsMessage: `Dopest Doc: New order ${order.orderNumber} received. Log in to your pharmacy account to review and process it.`,
      });
    } else {
      console.error(
        "Pharmacy order notification skipped: pharmacy user reference missing.",
        { orderId: order._id },
      );
    }

    return res.status(201).json({
      success: true,
      message: "Pharmacy order created successfully.",
      order,
    });
  } catch (error) {
    console.error("Create pharmacy order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to create pharmacy order.",
      ...(error.errors ? { errors: error.errors } : {}),
    });
  }
};

export const getMyPharmacyOrders = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their pharmacy orders.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const allowedStatuses = [
      "pending",
      "accepted",
      "rejected",
      "processing",
      "ready-for-pickup",
      "out-for-delivery",
      "delivered",
      "cancelled",
    ];

    const filter = {
      patient: req.user._id,
    };

    if (req.query.status) {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid pharmacy order status.",
        });
      }

      filter.status = req.query.status;
    }

    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      PharmacyOrder.find(filter)
        .populate("pharmacy", "pharmacyName phone address")
        .populate(
          "items.medicine",
          "medicineName genericName brandName strength dosageForm image",
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      PharmacyOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      pagination: {
        total,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
      orders,
    });
  } catch (error) {
    console.error("Get patient pharmacy orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy orders.",
    });
  }
};

export const getPharmacyIncomingOrders = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can view incoming pharmacy orders.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const allowedStatuses = [
      "pending",
      "accepted",
      "rejected",
      "processing",
      "ready-for-pickup",
      "out-for-delivery",
      "delivered",
      "cancelled",
    ];

    const filter = {
      pharmacy: pharmacy._id,
    };

    if (req.query.status) {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid pharmacy order status.",
        });
      }

      filter.status = req.query.status;
    }

    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      PharmacyOrder.find(filter)
        .populate("patient", "name email phone")
        .populate(
          "items.medicine",
          "medicineName genericName brandName strength dosageForm",
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      PharmacyOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      pagination: {
        total,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
      orders,
    });
  } catch (error) {
    console.error("Get pharmacy incoming orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve incoming pharmacy orders.",
    });
  }
};

export const acceptPharmacyOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can accept pharmacy orders.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let updatedOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOneAndUpdate(
        {
          _id: orderId,
          pharmacy: pharmacy._id,
          status: "pending",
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
        const existingOrder = await PharmacyOrder.exists({
          _id: orderId,
          pharmacy: pharmacy._id,
        }).session(session);

        failure = existingOrder
          ? {
              status: 400,
              message: "Only pending orders can be accepted.",
            }
          : {
              status: 404,
              message: "Pharmacy order not found.",
            };

        return;
      }

      await PharmacyOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "accepted",
            previousStatus: "pending",
            newStatus: "accepted",
            notes: "Pharmacy order accepted.",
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
        path: "patient",
        select: "name email phone",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm",
      },
    ]);

    let paymentInitiation = {
      attempted: false,
      success: false,
      message: "No automatic payment initiation was required.",
      payment: null,
      requiresReconciliation: false,
    };

    // Automatically initiate M-Pesa only for WhatsApp-created orders.
    if (
      updatedOrder.source === "whatsapp" &&
      updatedOrder.paymentMethod === "mpesa"
    ) {
      paymentInitiation.attempted = true;

      try {
        const patient = await User.findOne({
          _id: updatedOrder.patient?._id,
          role: "patient",
          isActive: true,
          "whatsappAccount.isVerified": true,
          "whatsappAccount.userId": { $type: "string" },
        }).select("_id phone whatsappAccount");

        if (!patient) {
          throw new Error(
            "The patient does not have an active, verified WhatsApp account link. Update the patient account before initiating payment.",
          );
        }

        const phoneDigits = String(patient.phone || "").replace(/\D/g, "");

        let mpesaPhoneNumber = "";

        if (/^0[17]\d{8}$/.test(phoneDigits)) {
          mpesaPhoneNumber = `254${phoneDigits.slice(1)}`;
        } else if (/^254[17]\d{8}$/.test(phoneDigits)) {
          mpesaPhoneNumber = phoneDigits;
        }

        if (!mpesaPhoneNumber) {
          throw new Error(
            "The patient's registered phone number is not a valid Kenyan M-Pesa number.",
          );
        }

        const result = await initiatePharmacyPaymentForPatient({
          patientId: patient._id,
          orderId: updatedOrder._id,
          phoneNumber: mpesaPhoneNumber,
        });

        paymentInitiation.success = true;
        paymentInitiation.message = "M-Pesa STK Push initiated successfully.";

        paymentInitiation.payment = {
          id: result.payment._id,
          status: result.payment.status,
          phoneNumber: result.payment.phoneNumber,
          amount: result.payment.amount,
          currency: result.payment.currency,
          checkoutRequestId: result.payment.checkoutRequestId,
        };
      } catch (paymentError) {
        console.error("WhatsApp order M-Pesa initiation failed:", {
          orderId: updatedOrder._id,
          message: paymentError.message,
          paymentId: paymentError.paymentId || null,
          requiresReconciliation: Boolean(paymentError.requiresReconciliation),
        });

        paymentInitiation.success = false;
        paymentInitiation.message = paymentError.requiresReconciliation
          ? "The M-Pesa request may have been accepted. Do not initiate another payment until this transaction is reconciled."
          : paymentError.message;

        paymentInitiation.payment = paymentError.paymentId || null;
        paymentInitiation.requiresReconciliation = Boolean(
          paymentError.requiresReconciliation,
        );
      }
    }

    // Notify the patient after acceptance and payment initiation have been
    // attempted. A payment failure does not undo pharmacy acceptance.
    if (updatedOrder.patient?._id) {
      let notificationMessage = `Your pharmacy order ${updatedOrder.orderNumber} has been accepted by ${updatedOrder.pharmacy?.pharmacyName || "the pharmacy"}.`;

      let smsMessage = `Dopest Doc: Your pharmacy order ${updatedOrder.orderNumber} has been accepted. The pharmacy will proceed with processing your order.`;

      if (paymentInitiation.attempted && paymentInitiation.success) {
        notificationMessage +=
          " An M-Pesa payment request has been sent to your registered phone. Please complete payment to allow processing.";

        smsMessage = `Dopest Doc: Order ${updatedOrder.orderNumber} accepted. Complete the M-Pesa payment request sent to your registered phone.`;
      } else if (paymentInitiation.attempted) {
        notificationMessage +=
          " We could not confirm M-Pesa payment initiation. Please contact the pharmacy or support before attempting another payment.";

        smsMessage = `Dopest Doc: Order ${updatedOrder.orderNumber} accepted, but payment initiation needs attention. Please contact the pharmacy or support before retrying.`;
      }

      void notifyUser({
        userId: updatedOrder.patient._id,
        event: "pharmacy-order-accepted",
        subject: "Pharmacy Order Accepted - Dopest Doc Healthcare",
        message: notificationMessage,
        smsMessage,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Pharmacy order accepted successfully.",
      order: updatedOrder,
      paymentInitiation,
    });
  } catch (error) {
    console.error("Accept pharmacy order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to accept pharmacy order.",
    });
  } finally {
    await session.endSession();
  }
};

export const rejectPharmacyOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can reject pharmacy orders.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const schema = z.object({
      rejectionReason: z.string().trim().min(3).max(1000),
    });

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid rejection information.",
        errors: validation.error.flatten(),
      });
    }

    const { rejectionReason } = validation.data;

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let rejectedOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: orderId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!order) {
        failure = {
          status: 404,
          message: "Pharmacy order not found.",
        };
        return;
      }

      if (order.status !== "pending") {
        failure = {
          status: 400,
          message: "Only pending orders can be rejected.",
        };
        return;
      }

      for (const item of order.items) {
        const medicine = await PharmacyMedicine.findOne({
          _id: item.medicine,
          pharmacy: pharmacy._id,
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
            pharmacy: pharmacy._id,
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
              pharmacy: pharmacy._id,
              medicine: medicine._id,
              performedBy: req.user._id,
              movementType: "return",
              quantity: item.quantity,
              previousStock,
              newStock,
              reason: "Stock restored after pharmacy order rejection.",
              reference: order.orderNumber,
            },
          ],
          { session },
        );
      }

      const updatedOrder = await PharmacyOrder.findOneAndUpdate(
        {
          _id: order._id,
          pharmacy: pharmacy._id,
          status: "pending",
        },
        {
          $set: {
            status: "rejected",
            rejectionReason,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        throw new Error("The pharmacy order status changed. Please try again.");
      }

      await PharmacyOrderAudit.create(
        [
          {
            order: updatedOrder._id,
            performedBy: req.user._id,
            action: "rejected",
            previousStatus: "pending",
            newStatus: "rejected",
            notes: rejectionReason,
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
        path: "patient",
        select: "name email phone",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm",
      },
    ]);

    // Notify the patient after successful rejection.
    if (rejectedOrder.patient?._id) {
      void notifyUser({
        userId: rejectedOrder.patient._id,
        event: "pharmacy-order-rejected",
        subject: "Pharmacy Order Rejected - Dopest Doc Healthcare",
        message: `Your pharmacy order ${rejectedOrder.orderNumber} was rejected by ${rejectedOrder.pharmacy?.pharmacyName || "the pharmacy"}. Reason: ${rejectedOrder.rejectionReason || rejectionReason}`,
        smsMessage: `Dopest Doc: Your pharmacy order ${rejectedOrder.orderNumber} was rejected. Reason: ${rejectionReason}`,
      });
    } else {
      console.error(
        "Pharmacy order rejection notification skipped: patient reference missing.",
        { orderId: rejectedOrder._id },
      );
    }

    return res.status(200).json({
      success: true,
      message: "Pharmacy order rejected successfully.",
      order: rejectedOrder,
    });
  } catch (error) {
    console.error("Reject pharmacy order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject pharmacy order.",
    });
  } finally {
    await session.endSession();
  }
};

export const assignPharmacyOrderCourier = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only verified pharmacies can assign couriers.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const schema = z
      .object({
        courierId: z
          .string()
          .trim()
          .refine(
            (value) => mongoose.Types.ObjectId.isValid(value),
            "Invalid courier ID.",
          ),
      })
      .strict();

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid courier assignment information.",
        errors: validation.error.flatten(),
      });
    }

    const courier = await User.findOne({
      _id: validation.data.courierId,
      role: "courier",
      isActive: true,
    }).select("_id name email phone");

    if (!courier) {
      return res.status(404).json({
        success: false,
        message: "Active courier account not found.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    let assignedOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: orderId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!order) {
        failure = {
          status: 404,
          message: "Pharmacy order not found.",
        };
        return;
      }

      if (order.fulfillmentMethod !== "delivery") {
        failure = {
          status: 400,
          message: "Couriers can only be assigned to delivery orders.",
        };
        return;
      }

      if (!["accepted", "processing"].includes(order.status)) {
        failure = {
          status: 400,
          message:
            "A courier can only be assigned to an accepted or processing order.",
        };
        return;
      }

      if (order.assignedCourier?.toString() === courier._id.toString()) {
        failure = {
          status: 409,
          message: "This courier is already assigned to the order.",
        };
        return;
      }

      const previousCourier = order.assignedCourier || null;

      const updated = await PharmacyOrder.findOneAndUpdate(
        {
          _id: order._id,
          pharmacy: pharmacy._id,
          status: order.status,
          assignedCourier: previousCourier,
        },
        {
          $set: {
            assignedCourier: courier._id,
            courierAssignedAt: new Date(),
            courierAssignedBy: req.user._id,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updated) {
        failure = {
          status: 409,
          message:
            "The order was modified by another request. Please try again.",
        };
        return;
      }

      await PharmacyOrderAudit.create(
        [
          {
            order: updated._id,
            performedBy: req.user._id,
            action: "courier-assigned",
            previousStatus: order.status,
            newStatus: order.status,
            notes: previousCourier
              ? `Courier reassigned to ${courier.name}.`
              : `Courier ${courier.name} assigned to the order.`,
          },
        ],
        { session },
      );

      assignedOrder = updated;
    });

    if (failure) {
      return res.status(failure.status).json({
        success: false,
        message: failure.message,
      });
    }

    await assignedOrder.populate([
      {
        path: "patient",
        select: "name email phone",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email",
      },
      {
        path: "assignedCourier",
        select: "name email phone",
      },
      {
        path: "courierAssignedBy",
        select: "name",
      },
    ]);

    void notifyUser({
      userId: courier._id,
      event: "delivery-courier-assigned",
      subject: "New Delivery Assignment - Dopest Doc Healthcare",
      message: `You have been assigned pharmacy order ${assignedOrder.orderNumber}. Please log in to your Dopest Doc Healthcare courier account to view the delivery details.`,
      smsMessage: `Dopest Doc: You have been assigned delivery order ${assignedOrder.orderNumber}. Log in to your courier account for details.`,
    });

    if (assignedOrder.patient?._id) {
      void notifyUser({
        userId: assignedOrder.patient._id,
        event: "delivery-courier-assigned",
        subject: "Courier Assigned - Dopest Doc Healthcare",
        message: `A courier has been assigned to your pharmacy order ${assignedOrder.orderNumber}. You will receive an update when your order is dispatched.`,
        smsMessage: `Dopest Doc: A courier has been assigned to your pharmacy order ${assignedOrder.orderNumber}.`,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Courier assigned successfully.",
      order: assignedOrder,
    });
  } catch (error) {
    console.error("Assign pharmacy order courier error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to assign courier to pharmacy order.",
    });
  } finally {
    await session.endSession();
  }
};

export const updatePharmacyOrderProgress = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can update order progress.",
      });
    }

    const validationSchema = z
      .object({
        status: z.enum([
          "processing",
          "ready-for-pickup",
          "out-for-delivery",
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
      .strict();

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order progress information.",
        errors: validation.error.flatten(),
      });
    }

    const { status, courierName, courierTrackingNumber, trackingUrl } =
      validation.data;

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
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
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Verified pharmacy profile not found.",
      });
    }

    let updatedOrder;
    let trackingNumber = null;
    let effectiveCourierName = courierName;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: orderId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!order) {
        throw createOrderError(404, "Pharmacy order not found.");
      }

      const previousStatus = order.status;

      const allowedTransitions = {
        accepted: ["processing"],
        processing: ["ready-for-pickup", "out-for-delivery"],
        "ready-for-pickup": ["delivered"],
        "out-for-delivery": ["delivered"],
      };

      if (!allowedTransitions[previousStatus]?.includes(status)) {
        throw createOrderError(
          400,
          `Cannot change order status from ${previousStatus} to ${status}.`,
        );
      }

      // Prepaid orders must have successful payment before processing.
      if (status === "processing") {
        const prepaidMethods = ["mpesa", "card", "bank-transfer"];

        if (
          prepaidMethods.includes(order.paymentMethod) &&
          order.paymentStatus !== "paid"
        ) {
          throw createOrderError(
            400,
            "Payment must be completed before this order can be processed.",
          );
        }
      }

      if (
        status === "ready-for-pickup" &&
        order.fulfillmentMethod !== "pickup"
      ) {
        throw createOrderError(
          400,
          "Only pickup orders can be marked ready for pickup.",
        );
      }

      if (
        status === "out-for-delivery" &&
        order.fulfillmentMethod !== "delivery"
      ) {
        throw createOrderError(400, "Only delivery orders can be dispatched.");
      }

      // Every app-managed delivery must have an assigned,
      // active courier before it can be dispatched.
      if (status === "out-for-delivery") {
        if (!order.assignedCourier) {
          throw createOrderError(
            400,
            "Assign a courier to this delivery before dispatching it.",
          );
        }

        const assignedCourier = await User.findOne({
          _id: order.assignedCourier,
          role: "courier",
          isActive: true,
        })
          .select("_id name")
          .session(session)
          .lean();

        if (!assignedCourier) {
          throw createOrderError(
            400,
            "The assigned courier is unavailable or inactive. Assign an active courier before dispatching.",
          );
        }

        // Use the registered courier name rather than an arbitrary
        // name supplied in the dispatch request.
        effectiveCourierName = assignedCourier.name;
      }

      if (
        status === "delivered" &&
        order.fulfillmentMethod === "delivery" &&
        !order.trackingNumber
      ) {
        throw createOrderError(
          400,
          "Delivery tracking information is missing.",
        );
      }

      const updateFields = {
        status,
      };

      let auditNotes = `Order status changed from ${previousStatus} to ${status}.`;

      if (status === "out-for-delivery") {
        trackingNumber =
          order.trackingNumber ||
          `DD-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

        updateFields.trackingNumber = trackingNumber;
        updateFields.courierName = effectiveCourierName;
        updateFields.courierTrackingNumber = courierTrackingNumber;
        updateFields.trackingUrl = trackingUrl;

        auditNotes += ` Internal tracking number: ${trackingNumber}.`;
        auditNotes += ` Assigned courier: ${effectiveCourierName}.`;
      }

      if (status === "delivered") {
        updateFields.deliveredAt = new Date();
      }

      const updated = await PharmacyOrder.findOneAndUpdate(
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
        throw createOrderError(
          409,
          "The order was modified by another request. Please try again.",
        );
      }

      await PharmacyOrderAudit.create(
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
        path: "patient",
        select: "name email phone",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "assignedCourier",
        select: "name phone email role",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm image",
      },
    ]);

    // Notify the patient about order progress.
    const pharmacyName = updatedOrder.pharmacy?.pharmacyName || "the pharmacy";

    const orderNumber = updatedOrder.orderNumber;

    const notificationMessages = {
      processing: {
        event: "pharmacy-order-processing",
        subject: "Pharmacy Order Being Processed - Dopest Doc Healthcare",
        message: `Your pharmacy order ${orderNumber} is now being processed by ${pharmacyName}.`,
        smsMessage: `Dopest Doc: Your pharmacy order ${orderNumber} is now being processed by ${pharmacyName}.`,
      },

      "ready-for-pickup": {
        event: "pharmacy-order-ready-for-pickup",
        subject: "Pharmacy Order Ready for Pickup - Dopest Doc Healthcare",
        message: `Your pharmacy order ${orderNumber} is ready for pickup at ${pharmacyName}.`,
        smsMessage: `Dopest Doc: Your pharmacy order ${orderNumber} is ready for pickup at ${pharmacyName}.`,
      },

      "out-for-delivery": {
        event: "pharmacy-order-dispatched",
        subject: "Pharmacy Order Dispatched - Dopest Doc Healthcare",
        message: `Your pharmacy order ${orderNumber} has been dispatched by ${pharmacyName}. Courier: ${effectiveCourierName}. Tracking number: ${trackingNumber}.${courierTrackingNumber ? ` External courier tracking: ${courierTrackingNumber}.` : ""}${trackingUrl ? ` Track your delivery: ${trackingUrl}` : ""}`,
        smsMessage: `Dopest Doc: Your pharmacy order ${orderNumber} is out for delivery. Courier: ${effectiveCourierName}. Tracking: ${trackingNumber}.${trackingUrl ? ` Track: ${trackingUrl}` : ""}`,
      },

      delivered: {
        event: "pharmacy-order-delivered",
        subject: "Pharmacy Order Delivered - Dopest Doc Healthcare",
        message: `Your pharmacy order ${orderNumber} has been successfully delivered by ${pharmacyName}. Thank you for choosing Dopest Doc Healthcare.`,
        smsMessage: `Dopest Doc: Your pharmacy order ${orderNumber} has been successfully delivered. Thank you for choosing Dopest Doc Healthcare.`,
      },
    };

    const notification = notificationMessages[status];

    if (updatedOrder.patient?._id && notification) {
      void notifyUser({
        userId: updatedOrder.patient._id,
        event: notification.event,
        subject: notification.subject,
        message: notification.message,
        smsMessage: notification.smsMessage,
      });
    } else {
      console.error(
        "Pharmacy order progress notification skipped: patient reference missing.",
        { orderId: updatedOrder._id, status },
      );
    }

    return res.status(200).json({
      success: true,
      message: "Pharmacy order progress updated successfully.",
      order: updatedOrder,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "Unable to generate a unique tracking number. Please try again.",
      });
    }

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : "Unable to update pharmacy order progress.",
    });
  } finally {
    await session.endSession();
  }
};

export const cancelPharmacyOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel pharmacy orders.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const schema = z.object({
      cancellationReason: z.string().trim().min(3).max(1000),
    });

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid cancellation information.",
        errors: validation.error.flatten(),
      });
    }

    const { cancellationReason } = validation.data;

    let cancelledOrder;
    let failure = null;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: orderId,
        patient: req.user._id,
      }).session(session);

      if (!order) {
        failure = {
          status: 404,
          message: "Pharmacy order not found.",
        };
        return;
      }

      if (!["pending", "accepted"].includes(order.status)) {
        failure = {
          status: 400,
          message: "This order can no longer be cancelled.",
        };
        return;
      }

      // Restore medicine stock for every cancelled order item.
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
              performedBy: req.user._id,
              movementType: "return",
              quantity: item.quantity,
              previousStock,
              newStock,
              reason: "Stock restored after patient order cancellation.",
              reference: order.orderNumber,
            },
          ],
          { session },
        );
      }

      // Update the order status.
      const updatedOrder = await PharmacyOrder.findOneAndUpdate(
        {
          _id: order._id,
          patient: req.user._id,
          status: order.status,
        },
        {
          $set: {
            status: "cancelled",
            cancelledAt: new Date(),
            cancellationReason,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        throw new Error("The pharmacy order status changed. Please try again.");
      }

      // Record the cancellation in the audit log.
      await PharmacyOrderAudit.create(
        [
          {
            order: updatedOrder._id,
            performedBy: req.user._id,
            action: "cancelled",
            previousStatus: order.status,
            newStatus: "cancelled",
            notes: cancellationReason,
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

    // Populate patient, pharmacy and medicine information.
    await cancelledOrder.populate([
      {
        path: "patient",
        select: "name email phone",
      },
      {
        path: "pharmacy",
        select: "pharmacyName phone email user",
        populate: {
          path: "user",
          select: "_id",
        },
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm",
      },
    ]);

    // Notify the pharmacy account about the patient cancellation.
    if (cancelledOrder.pharmacy?.user?._id) {
      void notifyUser({
        userId: cancelledOrder.pharmacy.user._id,
        event: "pharmacy-order-cancelled",
        subject: "Pharmacy Order Cancelled - Dopest Doc Healthcare",
        message: `Pharmacy order ${cancelledOrder.orderNumber} has been cancelled by the patient. Reason: ${cancelledOrder.cancellationReason || cancellationReason}. Stock has been restored to your inventory.`,
        smsMessage: `Dopest Doc: Order ${cancelledOrder.orderNumber} was cancelled by the patient. Reason: ${cancellationReason}. Stock has been restored.`,
      });
    } else {
      console.error(
        "Pharmacy order cancellation notification skipped: pharmacy user reference missing.",
        { orderId: cancelledOrder._id },
      );
    }

    // Confirm the cancellation to the patient.
    if (cancelledOrder.patient?._id) {
      void notifyUser({
        userId: cancelledOrder.patient._id,
        event: "pharmacy-order-cancellation-confirmed",
        subject:
          "Pharmacy Order Cancellation Confirmed - Dopest Doc Healthcare",
        message: `Your pharmacy order ${cancelledOrder.orderNumber} has been successfully cancelled. Reason: ${cancelledOrder.cancellationReason || cancellationReason}. Any eligible stock has been restored to the pharmacy inventory.`,
        smsMessage: `Dopest Doc: Your pharmacy order ${cancelledOrder.orderNumber} has been cancelled successfully. Reason: ${cancellationReason}.`,
      });
    } else {
      console.error(
        "Patient cancellation confirmation skipped: patient reference missing.",
        { orderId: cancelledOrder._id },
      );
    }

    return res.status(200).json({
      success: true,
      message: "Pharmacy order cancelled successfully.",
      order: cancelledOrder,
    });
  } catch (error) {
    console.error("Cancel pharmacy order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel pharmacy order.",
    });
  } finally {
    await session.endSession();
  }
};

export const getPharmacyOrderById = async (req, res) => {
  try {
    if (!["patient", "chemist"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view pharmacy orders.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    let filter = {
      _id: req.params.orderId,
    };

    if (req.user.role === "patient") {
      filter.patient = req.user._id;
    }

    if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
        isVerified: true,
      });

      if (!pharmacy) {
        return res.status(403).json({
          success: false,
          message: "Your pharmacy profile must be verified.",
        });
      }

      filter.pharmacy = pharmacy._id;
    }

    const order = await PharmacyOrder.findOne(filter)
      .populate("patient", "name email phone")
      .populate("pharmacy", "pharmacyName phone email address")
      .populate(
        "items.medicine",
        "medicineName genericName brandName strength dosageForm image",
      )
      .populate("items.prescription", "status issuedAt")
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get pharmacy order details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy order details.",
    });
  }
};

export const getPharmacyOrderStatistics = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can view pharmacy order statistics.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    const [statistics] = await PharmacyOrder.aggregate([
      {
        $match: {
          pharmacy: pharmacy._id,
        },
      },
      {
        $group: {
          _id: null,

          totalOrders: {
            $sum: 1,
          },

          pendingOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "pending"] }, 1, 0],
            },
          },

          acceptedOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "accepted"] }, 1, 0],
            },
          },

          rejectedOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "rejected"] }, 1, 0],
            },
          },

          processingOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "processing"] }, 1, 0],
            },
          },

          readyForPickupOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "ready-for-pickup"] }, 1, 0],
            },
          },

          outForDeliveryOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "out-for-delivery"] }, 1, 0],
            },
          },

          deliveredOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
            },
          },

          cancelledOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0],
            },
          },

          paidRevenue: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
            },
          },

          pendingPayments: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "pending"] },
                "$totalAmount",
                0,
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalOrders: 1,
          pendingOrders: 1,
          acceptedOrders: 1,
          rejectedOrders: 1,
          processingOrders: 1,
          readyForPickupOrders: 1,
          outForDeliveryOrders: 1,
          deliveredOrders: 1,
          cancelledOrders: 1,
          paidRevenue: { $round: ["$paidRevenue", 2] },
          pendingPayments: { $round: ["$pendingPayments", 2] },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      statistics: statistics || {
        totalOrders: 0,
        pendingOrders: 0,
        acceptedOrders: 0,
        rejectedOrders: 0,
        processingOrders: 0,
        readyForPickupOrders: 0,
        outForDeliveryOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        paidRevenue: 0,
        pendingPayments: 0,
      },
    });
  } catch (error) {
    console.error("Get pharmacy order statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy order statistics.",
    });
  }
};

export const getPharmacyOrderAuditHistory = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    if (!["patient", "chemist"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view pharmacy order history.",
      });
    }

    let orderFilter = {
      _id: orderId,
    };

    if (req.user.role === "patient") {
      orderFilter.patient = req.user._id;
    }

    if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
        isVerified: true,
      });

      if (!pharmacy) {
        return res.status(403).json({
          success: false,
          message: "Your pharmacy profile must be verified.",
        });
      }

      orderFilter.pharmacy = pharmacy._id;
    }

    const order = await PharmacyOrder.findOne(orderFilter)
      .select("_id orderNumber status patient pharmacy")
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy order not found.",
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    const [auditHistory, total] = await Promise.all([
      PharmacyOrderAudit.find({
        order: order._id,
      })
        .populate("performedBy", "name role")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      PharmacyOrderAudit.countDocuments({
        order: order._id,
      }),
    ]);

    return res.status(200).json({
      success: true,
      order: {
        id: order._id,
        orderNumber: order.orderNumber,
        currentStatus: order.status,
      },
      pagination: {
        total,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
      auditHistory,
    });
  } catch (error) {
    console.error("Get pharmacy order audit history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy order audit history.",
    });
  }
};

export const getPharmacyOrderAuditStatistics = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can view pharmacy audit statistics.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    const statistics = await PharmacyOrderAudit.aggregate([
      {
        $lookup: {
          from: "pharmacyorders",
          localField: "order",
          foreignField: "_id",
          as: "orderDetails",
        },
      },
      {
        $unwind: "$orderDetails",
      },
      {
        $match: {
          "orderDetails.pharmacy": pharmacy._id,
        },
      },
      {
        $group: {
          _id: null,

          totalAuditEvents: {
            $sum: 1,
          },

          createdOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "created"] }, 1, 0],
            },
          },

          acceptedOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "accepted"] }, 1, 0],
            },
          },

          rejectedOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "rejected"] }, 1, 0],
            },
          },

          processingOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "processing"] }, 1, 0],
            },
          },

          readyForPickupOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "ready-for-pickup"] }, 1, 0],
            },
          },

          outForDeliveryOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "out-for-delivery"] }, 1, 0],
            },
          },

          deliveredOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "delivered"] }, 1, 0],
            },
          },

          cancelledOrders: {
            $sum: {
              $cond: [{ $eq: ["$action", "cancelled"] }, 1, 0],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalAuditEvents: 1,
          createdOrders: 1,
          acceptedOrders: 1,
          rejectedOrders: 1,
          processingOrders: 1,
          readyForPickupOrders: 1,
          outForDeliveryOrders: 1,
          deliveredOrders: 1,
          cancelledOrders: 1,
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      statistics: statistics[0] || {
        totalAuditEvents: 0,
        createdOrders: 0,
        acceptedOrders: 0,
        rejectedOrders: 0,
        processingOrders: 0,
        readyForPickupOrders: 0,
        outForDeliveryOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
      },
    });
  } catch (error) {
    console.error("Get pharmacy order audit statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy audit statistics.",
    });
  }
};
