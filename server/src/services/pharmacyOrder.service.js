import mongoose from "mongoose";
import crypto from "crypto";
import { z } from "zod";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";
import PharmacyOrderAudit from "../models/pharmacyOrderAudit.model.js";
import Prescription from "../models/prescription.model.js";

const createOrderError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) {
    error.errors = errors;
  }

  return error;
};

const normalizeMedicineName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

const pharmacyOrderSchema = z.object({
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

const populatePharmacyOrder = async (order) => {
  if (!order) {
    return order;
  }

  await order.populate([
    {
      path: "pharmacy",
      select: "pharmacyName phone email address user",
      populate: {
        path: "user",
        select: "_id",
      },
    },
    {
      path: "items.medicine",
      select: "medicineName genericName strength dosageForm image",
    },
  ]);

  return order;
};

const findIdempotentOrder = async (idempotencyKey, patientId) => {
  if (!idempotencyKey) {
    return null;
  }

  const existingOrder = await PharmacyOrder.findOne({
    idempotencyKey,
  });

  if (!existingOrder) {
    return null;
  }

  if (existingOrder.patient.toString() !== patientId.toString()) {
    throw createOrderError(
      409,
      "This order request key is already associated with another patient.",
    );
  }

  return existingOrder;
};

export const createPharmacyOrderForPatient = async ({
  patientId,
  orderData,
  idempotencyKey = null,
  source = "api",
}) => {
  if (!patientId) {
    throw createOrderError(400, "Patient identification is required.");
  }

  if (!["api", "whatsapp"].includes(source)) {
    throw createOrderError(400, "Invalid pharmacy order source.");
  }

  if (
    idempotencyKey !== null &&
    (typeof idempotencyKey !== "string" ||
      !idempotencyKey.trim() ||
      idempotencyKey.trim().length > 128)
  ) {
    throw createOrderError(400, "Invalid pharmacy order request key.");
  }

  if (idempotencyKey) {
    idempotencyKey = idempotencyKey.trim();
  }

  const validation = pharmacyOrderSchema.safeParse(orderData);

  if (!validation.success) {
    throw createOrderError(
      400,
      "Invalid pharmacy order information.",
      validation.error.flatten(),
    );
  }

  const { items, fulfillmentMethod, deliveryAddress, paymentMethod, notes } =
    validation.data;

  // Return an existing order before performing any stock operations.
  const previouslyCreatedOrder = await findIdempotentOrder(
    idempotencyKey,
    patientId,
  );

  if (previouslyCreatedOrder) {
    return populatePharmacyOrder(previouslyCreatedOrder);
  }

  const medicineIds = items.map((item) => item.medicineId);

  if (new Set(medicineIds).size !== medicineIds.length) {
    throw createOrderError(
      400,
      "Duplicate medicines are not allowed in one order.",
    );
  }

  if (
    fulfillmentMethod === "delivery" &&
    (!deliveryAddress?.recipientName ||
      !deliveryAddress?.phone ||
      !deliveryAddress?.street ||
      !deliveryAddress?.city ||
      !deliveryAddress?.county)
  ) {
    throw createOrderError(
      400,
      "Complete delivery address information is required.",
    );
  }

  if (fulfillmentMethod === "delivery" && paymentMethod === "cash-on-pickup") {
    throw createOrderError(
      400,
      "Cash on pickup is only available for pickup orders.",
    );
  }

  if (fulfillmentMethod === "pickup" && paymentMethod === "cash-on-delivery") {
    throw createOrderError(
      400,
      "Cash on delivery is only available for delivery orders.",
    );
  }

  const orderNumber = `PH-${Date.now()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  const session = await mongoose.startSession();

  let createdOrder;
  let existingOrder;

  try {
    await session.withTransaction(async () => {
      // Check again inside the transaction to handle concurrent retries.
      if (idempotencyKey) {
        const matchingOrder = await PharmacyOrder.findOne({
          idempotencyKey,
        }).session(session);

        if (matchingOrder) {
          if (matchingOrder.patient.toString() !== patientId.toString()) {
            throw createOrderError(
              409,
              "This order request key is already associated with another patient.",
            );
          }

          existingOrder = matchingOrder;
          return;
        }
      }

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
            patient: patientId,
            status: "issued",
          }).session(session);

          if (!linkedPrescription) {
            throw createOrderError(
              400,
              `The prescription for ${medicine.medicineName} is invalid or unavailable.`,
            );
          }

          const existingPrescriptionOrder = await PharmacyOrder.exists({
            patient: patientId,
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
            (prescriptionItem) => {
              const prescribedName = normalizeMedicineName(
                prescriptionItem.medicationName,
              );

              const medicineName = normalizeMedicineName(medicine.medicineName);

              const genericName = normalizeMedicineName(medicine.genericName);

              const nameMatches =
                prescribedName === medicineName ||
                (genericName && prescribedName === genericName);

              const strengthMatches =
                normalizeMedicineName(prescriptionItem.strength) ===
                normalizeMedicineName(medicine.strength);

              return nameMatches && strengthMatches;
            },
          );

          if (
            !prescribedItem ||
            requestedItem.quantity > prescribedItem.quantity
          ) {
            throw createOrderError(
              400,
              `The requested medicine, strength, or quantity for ${medicine.medicineName} does not match the prescription.`,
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
              performedBy: patientId,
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
            source,
            patient: patientId,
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
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        ],
        { session },
      );

      await PharmacyOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: patientId,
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

    const orderToReturn = createdOrder || existingOrder;

    if (!orderToReturn) {
      throw createOrderError(500, "The pharmacy order could not be completed.");
    }

    return await populatePharmacyOrder(orderToReturn);
  } catch (error) {
    // A concurrent request may have committed the order while this request
    // was still processing. Recover the committed order instead of creating
    // another one or reporting a misleading stock/prescription error.
    if (idempotencyKey) {
      const recoveredOrder = await findIdempotentOrder(
        idempotencyKey,
        patientId,
      );

      if (recoveredOrder) {
        return await populatePharmacyOrder(recoveredOrder);
      }
    }

    if (error.code === 11000) {
      throw createOrderError(409, "A duplicate pharmacy order was detected.");
    }

    throw error;
  } finally {
    await session.endSession();
  }
};
