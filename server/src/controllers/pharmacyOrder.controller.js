import mongoose from "mongoose";
import crypto from "crypto";
import { createPharmacyOrderSchema } from "../schemas.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";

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

    const validation = createPharmacyOrderSchema.safeParse(req.body);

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

    if (fulfillmentMethod === "delivery") {
      const requiredAddressFields = [
        "recipientName",
        "phone",
        "street",
        "city",
        "county",
      ];

      const missingFields = requiredAddressFields.filter(
        (field) => !deliveryAddress?.[field]?.trim(),
      );

      if (missingFields.length > 0) {
        return res.status(400).json({
          success: false,
          message: "Complete delivery address information is required.",
          missingFields,
        });
      }
    }

    if (
      fulfillmentMethod === "pickup" &&
      paymentMethod === "cash-on-delivery"
    ) {
      return res.status(400).json({
        success: false,
        message: "Cash on delivery is not available for pickup orders.",
      });
    }

    if (
      fulfillmentMethod === "delivery" &&
      paymentMethod === "cash-on-pickup"
    ) {
      return res.status(400).json({
        success: false,
        message: "Cash on pickup is not available for delivery orders.",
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

      if (medicines.length !== medicineIds.length) {
        throw createOrderError(
          404,
          "One or more selected medicines could not be found.",
        );
      }

      const pharmacyId = medicines[0].pharmacy;

      const differentPharmacy = medicines.some(
        (medicine) => medicine.pharmacy.toString() !== pharmacyId.toString(),
      );

      if (differentPharmacy) {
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

      const medicineMap = new Map(
        medicines.map((medicine) => [medicine._id.toString(), medicine]),
      );

      const prescriptionCache = new Map();
      const orderItems = [];
      let subtotal = 0;

      for (const item of items) {
        const medicine = medicineMap.get(item.medicineId);

        if (!medicine.isAvailable || medicine.stockQuantity < item.quantity) {
          throw createOrderError(
            400,
            `Insufficient stock for ${medicine.medicineName}.`,
          );
        }

        if (medicine.expiryDate && medicine.expiryDate <= new Date()) {
          throw createOrderError(400, `${medicine.medicineName} has expired.`);
        }

        let prescription = null;

        if (medicine.requiresPrescription && !item.prescriptionId) {
          throw createOrderError(
            400,
            `A valid prescription is required for ${medicine.medicineName}.`,
          );
        }

        if (item.prescriptionId) {
          if (prescriptionCache.has(item.prescriptionId)) {
            prescription = prescriptionCache.get(item.prescriptionId);
          } else {
            prescription = await Prescription.findOne({
              _id: item.prescriptionId,
              patient: req.user._id,
              status: "issued",
            }).session(session);

            if (!prescription) {
              throw createOrderError(
                400,
                "The supplied prescription is invalid, cancelled, already dispensed, or does not belong to you.",
              );
            }

            const existingOrder = await PharmacyOrder.findOne({
              patient: req.user._id,
              status: {
                $nin: ["cancelled", "rejected"],
              },
              items: {
                $elemMatch: {
                  prescription: prescription._id,
                },
              },
            }).session(session);

            if (existingOrder) {
              throw createOrderError(
                409,
                "This prescription is already associated with another active pharmacy order.",
              );
            }

            prescriptionCache.set(item.prescriptionId, prescription);
          }

          const prescribedItem = prescription.items.find(
            (prescribed) =>
              prescribed.medicationName.trim().toLowerCase() ===
              medicine.medicineName.trim().toLowerCase(),
          );

          if (!prescribedItem) {
            throw createOrderError(
              400,
              `${medicine.medicineName} is not included in the supplied prescription.`,
            );
          }

          if (item.quantity > prescribedItem.quantity) {
            throw createOrderError(
              400,
              `The requested quantity for ${medicine.medicineName} exceeds the prescribed quantity.`,
            );
          }
        }

        const itemSubtotal = medicine.price * item.quantity;

        subtotal += itemSubtotal;

        orderItems.push({
          medicine: medicine._id,
          medicineName: medicine.medicineName,
          genericName: medicine.genericName || "",
          strength: medicine.strength || "",
          dosageForm: medicine.dosageForm || "",
          quantity: item.quantity,
          unitPrice: medicine.price,
          subtotal: itemSubtotal,
          requiresPrescription: medicine.requiresPrescription,
          prescription: prescription?._id || null,
        });
      }

      // Delivery pricing will be configured separately.
      const deliveryFee = 0;
      const totalAmount = subtotal + deliveryFee;

      // Reserve stock atomically for every ordered medicine.
      for (const item of orderItems) {
        const newStock =
          medicineMap.get(item.medicine.toString()).stockQuantity -
          item.quantity;

        const updatedMedicine = await PharmacyMedicine.findOneAndUpdate(
          {
            _id: item.medicine,
            pharmacy: pharmacyId,
            stockQuantity: { $gte: item.quantity },
            isAvailable: true,
            $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }],
          },
          {
            $inc: {
              stockQuantity: -item.quantity,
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
            `Stock for ${item.medicineName} changed during checkout. Please try again.`,
          );
        }

        await PharmacyInventoryMovement.create(
          [
            {
              pharmacy: pharmacyId,
              medicine: item.medicine,
              performedBy: req.user._id,
              movementType: "stock-out",
              quantity: item.quantity,
              previousStock: newStock + item.quantity,
              newStock,
              reason: "Stock reserved for pharmacy order.",
              reference: orderNumber,
            },
          ],
          { session },
        );
      }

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
            fulfillmentMethod,
            deliveryAddress:
              fulfillmentMethod === "delivery" ? deliveryAddress : undefined,
            paymentMethod: paymentMethod || null,
            paymentStatus: "pending",
            status: "pending",
            notes: notes || "",
          },
        ],
        { session },
      );

      createdOrder = order;
    });

    await createdOrder.populate([
      {
        path: "pharmacy",
        select: "pharmacyName phone address",
      },
      {
        path: "items.medicine",
        select: "medicineName genericName strength dosageForm",
      },
    ]);

    return res.status(201).json({
      success: true,
      message: "Pharmacy order placed successfully.",
      order: createdOrder,
    });
  } catch (error) {
    console.error("Create pharmacy order error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : "Failed to create pharmacy order.",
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
