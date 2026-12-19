import mongoose from "mongoose";
import crypto from "crypto";
import { z } from "zod";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";
import PharmacyOrderAudit from "../models/pharmacyOrderAudit.model.js";
import Prescription from "../models/prescription.model.js";

const createOrderError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const createPharmacyOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can place pharmacy orders.",
      });
    }

    const schema = z.object({
      items: z
        .array(
          z.object({
            medicineId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value)),
            quantity: z.number().int().min(1),
            prescriptionId: z
              .string()
              .refine((value) => mongoose.Types.ObjectId.isValid(value))
              .optional(),
          }),
        )
        .min(1)
        .max(30),

      fulfillmentMethod: z.enum(["delivery", "pickup"]),

      deliveryAddress: z
        .object({
          recipientName: z.string().trim().optional(),
          phone: z.string().trim().optional(),
          street: z.string().trim().optional(),
          city: z.string().trim().optional(),
          county: z.string().trim().optional(),
          country: z.string().trim().optional(),
          deliveryInstructions: z.string().trim().optional(),
        })
        .optional(),

      paymentMethod: z
        .enum([
          "mpesa",
          "card",
          "bank-transfer",
          "cash-on-delivery",
          "cash-on-pickup",
        ])
        .optional(),

      notes: z.string().trim().max(2000).optional(),
    });

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order information.",
        errors: validation.error.flatten(),
      });
    }

    const { items, fulfillmentMethod, deliveryAddress, paymentMethod, notes } =
      validation.data;

    const medicineIds = items.map((item) => item.medicineId);

    if (new Set(medicineIds).size !== medicineIds.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate medicines are not allowed in one order.",
      });
    }

    if (
      fulfillmentMethod === "delivery" &&
      (!deliveryAddress?.recipientName ||
        !deliveryAddress?.phone ||
        !deliveryAddress?.street ||
        !deliveryAddress?.city ||
        !deliveryAddress?.county)
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete delivery address information is required.",
      });
    }

    if (
      fulfillmentMethod === "delivery" &&
      paymentMethod === "cash-on-pickup"
    ) {
      return res.status(400).json({
        success: false,
        message: "Cash on pickup is only available for pickup orders.",
      });
    }

    if (
      fulfillmentMethod === "pickup" &&
      paymentMethod === "cash-on-delivery"
    ) {
      return res.status(400).json({
        success: false,
        message: "Cash on delivery is only available for delivery orders.",
      });
    }

    const orderNumber = `PH-${Date.now()}-${crypto
      .randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    let createdOrder;

    await session.withTransaction(async () => {
      const medicines = await PharmacyMedicine.find({
        _id: { $in: medicineIds },
      }).session(session);

      if (medicines.length !== items.length) {
        throw createOrderError(
          404,
          "One or more medicines could not be found.",
        );
      }

      const pharmacyId = medicines[0].pharmacy;

      const samePharmacy = medicines.every(
        (medicine) => medicine.pharmacy.toString() === pharmacyId.toString(),
      );

      if (!samePharmacy) {
        throw createOrderError(
          400,
          "All medicines in an order must belong to the same pharmacy.",
        );
      }

      const pharmacy = await ChemistProfile.findOne({
        _id: pharmacyId,
        isVerified: true,
        isAcceptingOrders: true,
      }).session(session);

      if (!pharmacy) {
        throw createOrderError(
          400,
          "This pharmacy is not verified or is not accepting orders.",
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
          throw createOrderError(
            400,
            `Insufficient stock or unavailable medicine: ${
              medicine?.medicineName || requestedItem.medicineId
            }.`,
          );
        }

        if (medicine.expiryDate && medicine.expiryDate <= now) {
          throw createOrderError(400, `${medicine.medicineName} has expired.`);
        }

        let linkedPrescription = null;

        if (medicine.requiresPrescription) {
          if (!requestedItem.prescriptionId) {
            throw createOrderError(
              400,
              `A valid prescription is required for ${medicine.medicineName}.`,
            );
          }

          linkedPrescription = await Prescription.findOne({
            _id: requestedItem.prescriptionId,
            patient: req.user._id,
            status: "issued",
          }).session(session);

          if (!linkedPrescription) {
            throw createOrderError(
              400,
              `The prescription for ${medicine.medicineName} is invalid or unavailable.`,
            );
          }

          const existingPrescriptionOrder = await PharmacyOrder.exists({
            patient: req.user._id,
            "items.prescription": linkedPrescription._id,
            status: { $nin: ["rejected", "cancelled"] },
          }).session(session);

          if (existingPrescriptionOrder) {
            throw createOrderError(
              409,
              "This prescription has already been used in another pharmacy order.",
            );
          }

          const prescribedItem = linkedPrescription.items.find(
            (prescriptionItem) =>
              prescriptionItem.medicationName.trim().toLowerCase() ===
              medicine.medicineName.trim().toLowerCase(),
          );

          if (
            !prescribedItem ||
            requestedItem.quantity > prescribedItem.quantity
          ) {
            throw createOrderError(
              400,
              `The requested quantity for ${medicine.medicineName} does not match the prescription.`,
            );
          }
        }

        const itemSubtotal = medicine.price * requestedItem.quantity;

        subtotal += itemSubtotal;

        orderItems.push({
          medicine: medicine._id,
          medicineName: medicine.medicineName,
          genericName: medicine.genericName,
          strength: medicine.strength,
          dosageForm: medicine.dosageForm,
          quantity: requestedItem.quantity,
          unitPrice: medicine.price,
          subtotal: itemSubtotal,
          requiresPrescription: medicine.requiresPrescription,
          prescription: linkedPrescription?._id || null,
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
          throw createOrderError(
            409,
            `Stock for ${medicine.medicineName} changed. Please try again.`,
          );
        }

        await PharmacyInventoryMovement.create(
          [
            {
              pharmacy: pharmacyId,
              medicine: medicine._id,
              performedBy: req.user._id,
              movementType: "stock-out",
              quantity: requestedItem.quantity,
              previousStock,
              newStock,
              reason: "Medicine reserved for a pharmacy order.",
              reference: orderNumber,
            },
          ],
          { session },
        );
      }

      const deliveryFee = 0;
      const totalAmount = subtotal + deliveryFee;

      const [order] = await PharmacyOrder.create(
        [
          {
            orderNumber,
            patient: req.user._id,
            pharmacy: pharmacyId,
            items: orderItems,
            subtotal,
            deliveryFee,
            totalAmount,
            currency: "KES",
            fulfillmentMethod,
            deliveryAddress:
              fulfillmentMethod === "delivery"
                ? {
                    ...deliveryAddress,
                    country: deliveryAddress.country || "Kenya",
                  }
                : undefined,
            status: "pending",
            paymentMethod: paymentMethod || null,
            paymentStatus: "pending",
            notes: notes || "",
          },
        ],
        { session },
      );

      // Record order creation in the same transaction.
      await PharmacyOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "created",
            previousStatus: null,
            newStatus: "pending",
            notes: "Pharmacy order created successfully.",
          },
        ],
        { session },
      );

      createdOrder = order;
    });

    await createdOrder.populate([
      {
        path: "pharmacy",
        select: "pharmacyName phone email address",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm image",
      },
    ]);

    return res.status(201).json({
      success: true,
      message: "Pharmacy order created successfully.",
      order: createdOrder,
    });
  } catch (error) {
    console.error("Create pharmacy order error:", error);

    if (error.status) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A duplicate pharmacy order was detected.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create pharmacy order.",
    });
  } finally {
    await session.endSession();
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

    return res.status(200).json({
      success: true,
      message: "Pharmacy order accepted successfully.",
      order: updatedOrder,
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

      // Payment safeguard:
      // Prepaid orders must have a successful payment before processing.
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
        updateFields.courierName = courierName;
        updateFields.courierTrackingNumber = courierTrackingNumber;
        updateFields.trackingUrl = trackingUrl;

        auditNotes += ` Internal tracking number: ${trackingNumber}.`;

        if (courierName) {
          auditNotes += ` Courier: ${courierName}.`;
        }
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
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm image",
      },
    ]);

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

    await cancelledOrder.populate([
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
