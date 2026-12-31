import mongoose from "mongoose";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyPayment from "../models/pharmacyPayment.model.js";
import PharmacyMpesaCallback from "../models/pharmacyMpesaCallback.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import { initiateMpesaStkPush } from "../utils/mpesa.js";
import { initiatePaymentSchema } from "../schemas.js";

const createPaymentError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const initiatePharmacyPaymentForPatient = async ({
  patientId,
  orderId,
  phoneNumber,
  processCallback = null,
}) => {
  let payment;
  let stkRequestAttempted = false;

  if (!patientId || !mongoose.Types.ObjectId.isValid(patientId)) {
    throw createPaymentError(400, "A valid patient ID is required.");
  }

  // Convert MongoDB ObjectIds to strings before Zod validation.
  const validation = initiatePaymentSchema.safeParse({
    orderId: orderId?.toString?.() ?? orderId,
    phoneNumber: String(phoneNumber ?? "").trim(),
  });

  if (!validation.success) {
    console.error("Pharmacy payment validation failed:", {
      orderIdValid: validation.data?.orderId !== undefined,
      issues: validation.error.issues.map((issue) => ({
        path: issue.path,
        message: issue.message,
      })),
    });

    throw createPaymentError(400, "Invalid pharmacy payment information.");
  }

  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: validation.data.orderId,
        patient: patientId,
      }).session(session);

      if (!order) {
        throw createPaymentError(404, "Pharmacy order not found.");
      }

      if (order.status !== "accepted") {
        throw createPaymentError(
          400,
          "The pharmacy must accept the order before payment can be initiated.",
        );
      }

      if (order.paymentMethod !== "mpesa") {
        throw createPaymentError(
          400,
          "This order is not configured for M-Pesa payment.",
        );
      }

      if (order.paymentStatus === "paid") {
        throw createPaymentError(409, "This order has already been paid for.");
      }

      if (order.paymentStatus === "refunded") {
        throw createPaymentError(400, "This order has already been refunded.");
      }

      const amount = Number(order.totalAmount);

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw createPaymentError(
          400,
          "The order has an invalid payment amount. Please contact the pharmacy.",
        );
      }

      const pharmacy = await ChemistProfile.findOne({
        _id: order.pharmacy,
        isVerified: true,
        isAcceptingOrders: true,
      }).session(session);

      if (!pharmacy) {
        throw createPaymentError(
          400,
          "The pharmacy is not currently available to process payments.",
        );
      }

      const existingPayment = await PharmacyPayment.findOne({
        order: order._id,
        status: {
          $in: ["pending", "processing"],
        },
      }).session(session);

      if (existingPayment) {
        throw createPaymentError(
          409,
          "A payment request is already being processed for this order.",
        );
      }

      const createdPayments = await PharmacyPayment.create(
        [
          {
            order: order._id,
            patient: patientId,
            pharmacy: order.pharmacy,
            paymentMethod: "mpesa",
            amount,
            currency: "KES",
            status: "processing",
            phoneNumber: validation.data.phoneNumber,
            accountReference: order.orderNumber,
            initiatedAt: new Date(),
          },
        ],
        { session },
      );

      payment = createdPayments[0];

      order.paymentStatus = "pending";
      await order.save({ session });
    });

    stkRequestAttempted = true;

    const stkResponse = await initiateMpesaStkPush({
      phoneNumber: validation.data.phoneNumber,
      amount: payment.amount,
      orderNumber: payment.accountReference,
    });

    if (
      typeof stkResponse.merchantRequestId !== "string" ||
      !stkResponse.merchantRequestId.trim() ||
      typeof stkResponse.checkoutRequestId !== "string" ||
      !stkResponse.checkoutRequestId.trim()
    ) {
      throw new Error(
        "Safaricom may have accepted the request, but returned incomplete transaction references. Payment requires reconciliation.",
      );
    }

    const updatedPayment = await PharmacyPayment.findOneAndUpdate(
      {
        _id: payment._id,
        status: "processing",
        checkoutRequestId: null,
      },
      {
        $set: {
          merchantRequestId: stkResponse.merchantRequestId.trim(),
          checkoutRequestId: stkResponse.checkoutRequestId.trim(),
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );

    if (!updatedPayment) {
      throw new Error(
        "Safaricom may have accepted the request, but its transaction references could not be saved. Payment requires reconciliation.",
      );
    }

    const pendingCallback = await PharmacyMpesaCallback.findOne({
      checkoutRequestId: updatedPayment.checkoutRequestId,
      status: "pending",
    });

    if (pendingCallback && typeof processCallback === "function") {
      try {
        const callbackProcessingResult = await processCallback(
          pendingCallback._id,
        );

        console.log("Early M-Pesa callback recovery:", {
          paymentId: updatedPayment._id,
          checkoutRequestId: updatedPayment.checkoutRequestId,
          result: callbackProcessingResult.result,
        });
      } catch (callbackError) {
        console.error(
          "Early M-Pesa callback recovery failed:",
          callbackError.message,
        );
      }
    }

    const finalPayment = await PharmacyPayment.findById(updatedPayment._id);

    if (!finalPayment) {
      throw new Error(
        "The payment request was initiated, but its record could not be reloaded. Reconciliation is required.",
      );
    }

    return {
      payment: finalPayment,
      customerMessage: stkResponse.customerMessage || "",
    };
  } catch (error) {
    if (error.code === 11000) {
      const duplicateError = createPaymentError(
        409,
        "An active payment already exists for this order.",
      );

      duplicateError.paymentId = payment?._id || null;
      duplicateError.requiresReconciliation = false;

      throw duplicateError;
    }

    if (payment && !stkRequestAttempted && !payment.checkoutRequestId) {
      await PharmacyPayment.findOneAndUpdate(
        {
          _id: payment._id,
          status: "processing",
          checkoutRequestId: null,
        },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            resultDescription:
              "Payment initiation failed before the Safaricom request was attempted.",
          },
        },
      ).catch((updateError) => {
        console.error(
          "Failed to update pharmacy payment:",
          updateError.message,
        );
      });
    }

    error.paymentId = payment?._id || null;
    error.requiresReconciliation = stkRequestAttempted;

    throw error;
  } finally {
    await session.endSession();
  }
};
