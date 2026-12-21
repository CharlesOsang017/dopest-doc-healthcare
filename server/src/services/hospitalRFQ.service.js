import crypto from "crypto";
import mongoose from "mongoose";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import SupplierProfile from "../models/supplierProfile.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import HospitalRequestForQuotation from "../models/hospitalRequestForQuotation.model.js";
import HospitalSupplierQuotation from "../models/hospitalSupplierQuotation.model.js";
import HospitalRFQAudit from "../models/hospitalRFQAudit.model.js";
import { submitHospitalQuotationSchema } from "../schemas.js";
import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

const createRFQError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const generateRFQNumber = () =>
  `RFQ-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

const generateQuotationNumber = () =>
  `QUO-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

export const createHospitalRFQ = async ({ user, rfqData }) => {
  if (!user?._id) {
    throw createRFQError(401, "Authentication is required.");
  }

  const validation = createHospitalRFQSchema.safeParse(rfqData);

  if (!validation.success) {
    throw createRFQError(
      400,
      "Invalid request for quotation information.",
      validation.error.flatten(),
    );
  }

  const data = validation.data;
  const session = await mongoose.startSession();

  let createdRFQ;

  try {
    await session.withTransaction(async () => {
      const access = await getHospitalProcurementAccess({
        user,
        departmentId: data.departmentId,
        permission: "canCreateOrders",
      });

      const hospital = await HospitalProfile.findOne({
        _id: access.hospitalId,
        licenseVerificationStatus: "verified",
      }).session(session);

      if (!hospital) {
        throw createRFQError(
          403,
          "Your hospital profile must be verified before creating RFQs.",
        );
      }

      let department = null;

      if (data.departmentId) {
        department = await HospitalDepartment.findOne({
          _id: data.departmentId,
          hospital: hospital._id,
          isActive: true,
        }).session(session);

        if (!department) {
          throw createRFQError(
            404,
            "The selected department is inactive or does not belong to your hospital.",
          );
        }
      } else if (!access.isHospitalOwner) {
        throw createRFQError(
          403,
          "Hospital staff must select an authorized department.",
        );
      }

      if (data.invitedSuppliers.length || data.invitedPharmacies.length) {
        const [suppliers, pharmacies] = await Promise.all([
          SupplierProfile.find({
            _id: { $in: data.invitedSuppliers },
            verificationStatus: "verified",
            isAcceptingQuotations: true,
          }).session(session),

          ChemistProfile.find({
            _id: { $in: data.invitedPharmacies },
            isVerified: true,
            isAcceptingOrders: true,
          }).session(session),
        ]);

        if (suppliers.length !== data.invitedSuppliers.length) {
          throw createRFQError(
            400,
            "One or more invited suppliers are unverified or unavailable.",
          );
        }

        if (pharmacies.length !== data.invitedPharmacies.length) {
          throw createRFQError(
            400,
            "One or more invited pharmacies are unverified or unavailable.",
          );
        }
      }

      const medicineIds = data.items
        .filter((item) => item.medicineId)
        .map((item) => item.medicineId);

      const medicines = medicineIds.length
        ? await PharmacyMedicine.find({
            _id: { $in: medicineIds },
          }).session(session)
        : [];

      if (medicines.length !== medicineIds.length) {
        throw createRFQError(
          404,
          "One or more referenced medicines could not be found.",
        );
      }

      const rfqItems = data.items.map((requestedItem) => {
        const medicine = requestedItem.medicineId
          ? medicines.find(
              (item) => item._id.toString() === requestedItem.medicineId,
            )
          : null;

        if (
          medicine &&
          medicine.medicineName.toLowerCase() !==
            requestedItem.medicineName.toLowerCase()
        ) {
          throw createRFQError(
            400,
            `Medicine name does not match catalogue record: ${requestedItem.medicineName}.`,
          );
        }

        return {
          medicine: medicine?._id || null,
          medicineName: medicine?.medicineName || requestedItem.medicineName,
          genericName: medicine?.genericName || requestedItem.genericName,
          brandName: medicine?.brandName || requestedItem.brandName,
          strength: medicine?.strength || requestedItem.strength,
          dosageForm: medicine?.dosageForm || requestedItem.dosageForm,
          manufacturer: medicine?.manufacturer || requestedItem.manufacturer,
          packSize: medicine?.packSize || requestedItem.packSize,
          quantity: requestedItem.quantity,
          specifications: requestedItem.specifications,
        };
      });

      const rfqNumber = generateRFQNumber();

      const [rfq] = await HospitalRequestForQuotation.create(
        [
          {
            rfqNumber,
            hospital: hospital._id,
            department: department?._id || null,
            createdBy: user._id,
            title: data.title,
            description: data.description,
            items: rfqItems,
            currency: data.currency,
            deliveryAddress: data.deliveryAddress,
            deliveryDeadline: data.deliveryDeadline,
            closingAt: data.closingAt,
            isOpenInvitation: data.isOpenInvitation,
            invitedSuppliers: data.invitedSuppliers,
            invitedPharmacies: data.invitedPharmacies,
            status: "draft",
          },
        ],
        { session },
      );

      await HospitalRFQAudit.create(
        [
          {
            rfq: rfq._id,
            performedBy: user._id,
            action: "created",
            previousStatus: null,
            newStatus: "draft",
            notes: "Request for quotation created.",
          },
        ],
        { session },
      );

      createdRFQ = rfq;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw createRFQError(
        409,
        "A duplicate RFQ number was generated. Please retry.",
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }

  return createdRFQ;
};

export const publishHospitalRFQ = async ({ user, rfqId }) => {
  if (!user?._id) {
    throw createRFQError(401, "Authentication is required.");
  }

  if (!mongoose.Types.ObjectId.isValid(rfqId)) {
    throw createRFQError(400, "Invalid RFQ ID.");
  }

  const session = await mongoose.startSession();
  let publishedRFQ;

  try {
    await session.withTransaction(async () => {
      const rfq =
        await HospitalRequestForQuotation.findById(rfqId).session(session);

      if (!rfq) {
        throw createRFQError(404, "Request for quotation not found.");
      }

      const access = await getHospitalProcurementAccess({
        user,
        hospitalId: rfq.hospital,
        departmentId: rfq.department || null,
        permission: "canCreateOrders",
      });

      if (rfq.department) {
        const department = await HospitalDepartment.findOne({
          _id: rfq.department,
          hospital: rfq.hospital,
          isActive: true,
          "purchasingPermissions.canCreateOrders": true,
        }).session(session);

        if (!department) {
          throw createRFQError(
            403,
            "This department is inactive or cannot publish procurement requests.",
          );
        }
      } else if (!access.isHospitalOwner) {
        throw createRFQError(
          403,
          "Hospital staff cannot publish hospital-wide RFQs.",
        );
      }

      if (rfq.status !== "draft") {
        throw createRFQError(400, "Only draft RFQs can be published.");
      }

      if (rfq.closingAt <= new Date()) {
        throw createRFQError(
          400,
          "The RFQ closing date must be in the future.",
        );
      }

      if (
        !rfq.isOpenInvitation &&
        !rfq.invitedSuppliers.length &&
        !rfq.invitedPharmacies.length
      ) {
        throw createRFQError(
          400,
          "A private RFQ must have at least one invited supplier or pharmacy.",
        );
      }

      rfq.status = "published";
      await rfq.save({ session });

      await HospitalRFQAudit.create(
        [
          {
            rfq: rfq._id,
            performedBy: user._id,
            action: "published",
            previousStatus: "draft",
            newStatus: "published",
            notes: "Request for quotation published successfully.",
          },
        ],
        { session },
      );

      publishedRFQ = rfq;
    });
  } finally {
    await session.endSession();
  }

  return publishedRFQ;
};

export const submitHospitalQuotation = async ({
  user,
  rfqId,
  quotationData,
}) => {
  if (!user?._id) {
    throw createRFQError(401, "Authentication is required.");
  }

  if (!mongoose.Types.ObjectId.isValid(rfqId)) {
    throw createRFQError(400, "Invalid RFQ ID.");
  }

  const validation = submitHospitalQuotationSchema.safeParse(quotationData);

  if (!validation.success) {
    throw createRFQError(
      400,
      "Invalid quotation information.",
      validation.error.flatten(),
    );
  }

  const data = validation.data;
  const isSupplier = user.role === "supplier";
  const isPharmacy = user.role === "chemist";

  if (!isSupplier && !isPharmacy) {
    throw createRFQError(
      403,
      "Only verified suppliers and pharmacies can submit quotations.",
    );
  }

  const session = await mongoose.startSession();
  let submittedQuotation;

  try {
    await session.withTransaction(async () => {
      const rfq =
        await HospitalRequestForQuotation.findById(rfqId).session(session);

      if (!rfq) {
        throw createRFQError(404, "Request for quotation not found.");
      }

      if (rfq.status !== "published" || rfq.closingAt <= new Date()) {
        throw createRFQError(
          400,
          "This RFQ is no longer accepting quotations.",
        );
      }

      let provider;
      let providerField;

      if (isSupplier) {
        provider = await SupplierProfile.findOne({
          user: user._id,
          verificationStatus: "verified",
          isAcceptingQuotations: true,
        }).session(session);

        providerField = "supplier";
      } else {
        provider = await ChemistProfile.findOne({
          user: user._id,
          isVerified: true,
          isAcceptingOrders: true,
        }).session(session);

        providerField = "pharmacy";
      }

      if (!provider) {
        throw createRFQError(
          403,
          "Your provider profile is not verified or accepting quotations.",
        );
      }

      const invitationField = isSupplier
        ? "invitedSuppliers"
        : "invitedPharmacies";

      const invited = rfq[invitationField].some(
        (id) => id.toString() === provider._id.toString(),
      );

      if (!rfq.isOpenInvitation && !invited) {
        throw createRFQError(
          403,
          "Your business has not been invited to this RFQ.",
        );
      }

      if (data.items.length !== rfq.items.length) {
        throw createRFQError(
          400,
          "Your quotation must include every item requested in the RFQ.",
        );
      }

      const requestedItems = new Map(
        rfq.items.map((item) => [item._id.toString(), item]),
      );

      const quotationItems = [];
      let subtotal = 0;

      for (const submittedItem of data.items) {
        const requestedItem = requestedItems.get(submittedItem.rfqItemId);

        if (!requestedItem) {
          throw createRFQError(
            400,
            "Your quotation contains an item that was not requested.",
          );
        }

        if (submittedItem.availableQuantity < requestedItem.quantity) {
          throw createRFQError(
            400,
            `Insufficient available quantity for ${requestedItem.medicineName}.`,
          );
        }

        const itemSubtotal =
          Math.round(requestedItem.quantity * submittedItem.unitPrice * 100) /
          100;

        subtotal += itemSubtotal;

        quotationItems.push({
          rfqItem: requestedItem._id,
          medicineName: requestedItem.medicineName,
          quantity: requestedItem.quantity,
          availableQuantity: submittedItem.availableQuantity,
          unitPrice: submittedItem.unitPrice,
          subtotal: itemSubtotal,
          brandName: submittedItem.brandName,
          manufacturer: submittedItem.manufacturer,
          notes: submittedItem.notes,
        });
      }

      subtotal = Math.round(subtotal * 100) / 100;

      const totalAmount = Math.round((subtotal + data.deliveryFee) * 100) / 100;

      const quotationPayload = {
        quotationNumber: generateQuotationNumber(),
        rfq: rfq._id,
        providerType: isSupplier ? "supplier" : "pharmacy",
        [providerField]: provider._id,
        submittedBy: user._id,
        items: quotationItems,
        subtotal,
        deliveryFee: data.deliveryFee,
        totalAmount,
        currency: rfq.currency,
        estimatedDeliveryDate: data.estimatedDeliveryDate || null,
        validUntil: data.validUntil,
        paymentTerms: data.paymentTerms,
        deliveryTerms: data.deliveryTerms,
        notes: data.notes,
      };

      const [quotation] = await HospitalSupplierQuotation.create(
        [quotationPayload],
        { session },
      );

      await HospitalRFQAudit.create(
        [
          {
            rfq: rfq._id,
            quotation: quotation._id,
            performedBy: user._id,
            action: "quotation-submitted",
            previousStatus: rfq.status,
            newStatus: rfq.status,
            notes: `${isSupplier ? "Supplier" : "Pharmacy"} submitted quotation ${quotation.quotationNumber}.`,
          },
        ],
        { session },
      );

      submittedQuotation = quotation;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw createRFQError(
        409,
        "Your business has already submitted a quotation for this RFQ.",
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }

  return submittedQuotation;
};

export const awardHospitalRFQQuotation = async ({
  user,
  rfqId,
  quotationId,
}) => {
  if (
    !mongoose.Types.ObjectId.isValid(rfqId) ||
    !mongoose.Types.ObjectId.isValid(quotationId)
  ) {
    throw createRFQError(400, "Invalid RFQ or quotation ID.");
  }

  if (!user?._id) {
    throw createRFQError(401, "Authentication is required.");
  }

  const session = await mongoose.startSession();
  let awardedQuotation = null;

  try {
    await session.withTransaction(async () => {
      const rfq =
        await HospitalRequestForQuotation.findById(rfqId).session(session);

      if (!rfq) {
        throw createRFQError(404, "Request for quotation not found.");
      }

      // Verify department-level approval permissions.
      const access = await getHospitalProcurementAccess({
        user,
        hospitalId: rfq.hospital,
        departmentId: rfq.department || null,
        permission: "canApproveOrders",
      });

      if (!access.isHospitalOwner && !rfq.department) {
        throw createRFQError(
          403,
          "Only hospital owners can award hospital-wide quotations.",
        );
      }

      if (rfq.status !== "published") {
        throw createRFQError(
          400,
          "Only published RFQs can have quotations awarded.",
        );
      }

      if (rfq.closingAt <= new Date()) {
        throw createRFQError(
          400,
          "The quotation submission deadline has passed.",
        );
      }

      // Find the selected quotation belonging to this RFQ.
      const quotation = await HospitalSupplierQuotation.findOne({
        _id: quotationId,
        rfq: rfq._id,
        status: { $in: ["submitted", "shortlisted"] },
      }).session(session);

      if (!quotation) {
        throw createRFQError(404, "Eligible quotation not found for this RFQ.");
      }

      const previousQuotationStatus = quotation.status;
      const previousRFQStatus = rfq.status;
      const awardDate = new Date();

      // Award the selected quotation.
      quotation.status = "awarded";
      quotation.awardedAt = awardDate;

      await quotation.save({ session });

      // Reject all competing submitted or shortlisted quotations.
      const competingQuotations = await HospitalSupplierQuotation.find({
        rfq: rfq._id,
        _id: { $ne: quotation._id },
        status: { $in: ["submitted", "shortlisted"] },
      }).session(session);

      for (const competingQuotation of competingQuotations) {
        const previousStatus = competingQuotation.status;

        competingQuotation.status = "rejected";

        await competingQuotation.save({ session });

        await HospitalRFQAudit.create(
          [
            {
              rfq: rfq._id,
              quotation: competingQuotation._id,
              performedBy: user._id,
              action: "quotation-rejected",
              previousStatus,
              newStatus: "rejected",
              notes:
                "Quotation rejected because another quotation was awarded.",
            },
          ],
          { session },
        );
      }

      // Mark the RFQ as awarded.
      rfq.status = "awarded";
      rfq.awardedQuotation = quotation._id;
      rfq.awardedAt = awardDate;

      await rfq.save({ session });

      // Record both audit events.
      await HospitalRFQAudit.create(
        [
          {
            rfq: rfq._id,
            quotation: quotation._id,
            performedBy: user._id,
            action: "quotation-awarded",
            previousStatus: previousQuotationStatus,
            newStatus: "awarded",
            notes: `Quotation ${quotation.quotationNumber} was awarded.`,
          },
          {
            rfq: rfq._id,
            quotation: quotation._id,
            performedBy: user._id,
            action: "closed",
            previousStatus: previousRFQStatus,
            newStatus: "awarded",
            notes: "RFQ closed after a quotation was awarded.",
          },
        ],
        { session, ordered: true },
      );

      awardedQuotation = quotation;
    });
  } finally {
    await session.endSession();
  }

  return awardedQuotation;
};
