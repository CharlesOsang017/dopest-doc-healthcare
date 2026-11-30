import mongoose from "mongoose";
import { initiatePaymentSchema } from "../schemas.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyPayment from "../models/pharmacyPayment.model.js";
import { initiateMpesaStkPush, queryMpesaStkPush } from "../utils/mpesa.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";

export const initiatePharmacyPayment = async (req, res) => {
  let payment;

  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can initiate pharmacy payments.",
      });
    }

    const validation = initiatePaymentSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy payment information.",
        errors: validation.error.flatten(),
      });
    }

    const { orderId, phoneNumber } = validation.data;

    await session.withTransaction(async () => {
      const order = await PharmacyOrder.findOne({
        _id: orderId,
        patient: req.user._id,
      }).session(session);

      if (!order) {
        throw createOrderError(404, "Pharmacy order not found.");
      }

      // The pharmacy must accept the order before payment.
      if (order.status !== "accepted") {
        throw createOrderError(
          400,
          "The pharmacy must accept the order before payment can be initiated.",
        );
      }

      if (order.paymentMethod !== "mpesa") {
        throw createOrderError(
          400,
          "This order is not configured for M-Pesa payment.",
        );
      }

      if (order.paymentStatus === "paid") {
        throw createOrderError(409, "This order has already been paid for.");
      }

      if (order.paymentStatus === "refunded") {
        throw createOrderError(400, "This order has already been refunded.");
      }

      const pharmacy = await ChemistProfile.findOne({
        _id: order.pharmacy,
        isVerified: true,
        isAcceptingOrders: true,
      }).session(session);

      if (!pharmacy) {
        throw createOrderError(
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
        throw createOrderError(
          409,
          "A payment request is already being processed for this order.",
        );
      }

      const createdPayments = await PharmacyPayment.create(
        [
          {
            order: order._id,
            patient: req.user._id,
            pharmacy: order.pharmacy,
            paymentMethod: "mpesa",
            amount: order.totalAmount,
            currency: "KES",
            status: "processing",
            phoneNumber,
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

    const stkResponse = await initiateMpesaStkPush({
      phoneNumber,
      amount: Math.ceil(payment.amount),
      orderNumber: payment.accountReference,
    });

    payment.merchantRequestId = stkResponse.merchantRequestId;
    payment.checkoutRequestId = stkResponse.checkoutRequestId;

    await payment.save();

    return res.status(200).json({
      success: true,
      message: "M-Pesa payment request initiated successfully.",
      payment: {
        id: payment._id,
        order: payment.order,
        amount: payment.amount,
        currency: payment.currency,
        phoneNumber: payment.phoneNumber,
        status: payment.status,
        merchantRequestId: payment.merchantRequestId,
        checkoutRequestId: payment.checkoutRequestId,
      },
      customerMessage: stkResponse.customerMessage,
    });
  } catch (error) {
    console.error("Initiate pharmacy payment error:", error);

    if (payment && !payment.checkoutRequestId) {
      await PharmacyPayment.findOneAndUpdate(
        {
          _id: payment._id,
          status: { $in: ["pending", "processing"] },
          checkoutRequestId: null,
        },
        {
          $set: {
            status: "failed",
            failedAt: new Date(),
            resultDescription: "Unable to initiate the M-Pesa payment request.",
          },
        },
      ).catch((updateError) => {
        console.error(
          "Failed to update pharmacy payment:",
          updateError.message,
        );
      });
    }

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : "Unable to initiate pharmacy payment.",
    });
  } finally {
    await session.endSession();
  }
};

export const handleMpesaCallback = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const callback = req.body?.Body?.stkCallback;

    if (!callback?.CheckoutRequestID) {
      return res.status(400).json({
        success: false,
        message: "Invalid M-Pesa callback payload.",
      });
    }

    const {
      CheckoutRequestID,
      MerchantRequestID,
      ResultCode,
      ResultDesc,
      CallbackMetadata,
    } = callback;

    const metadataItems = CallbackMetadata?.Item || [];

    const getMetadataValue = (name) =>
      metadataItems.find((item) => item.Name === name)?.Value;

    const amount = getMetadataValue("Amount");
    const phoneNumber = getMetadataValue("PhoneNumber");
    const mpesaReceiptNumber = getMetadataValue("MpesaReceiptNumber");
    const transactionDate = getMetadataValue("TransactionDate");

    let queryResult = null;

    // Independently verify successful callbacks with Safaricom.
    if (Number(ResultCode) === 0) {
      queryResult = await queryMpesaStkPush(CheckoutRequestID);

      if (
        queryResult?.CheckoutRequestID !== CheckoutRequestID ||
        Number(queryResult?.ResultCode) !== 0
      ) {
        console.error("M-Pesa STK Query verification failed:", {
          checkoutRequestId: CheckoutRequestID,
          resultCode: queryResult?.ResultCode,
          resultDescription: queryResult?.ResultDesc,
        });

        return res.status(202).json({
          success: false,
          message: "Payment confirmation is pending independent verification.",
        });
      }
    }

    await session.withTransaction(async () => {
      const payment = await PharmacyPayment.findOne({
        checkoutRequestId: CheckoutRequestID,
      }).session(session);

      if (!payment) {
        throw new Error("PAYMENT_NOT_FOUND");
      }

      // Ignore duplicate successful callbacks.
      if (payment.status === "successful") {
        return;
      }

      if (["refunded", "cancelled"].includes(payment.status)) {
        return;
      }

      if (
        payment.merchantRequestId &&
        MerchantRequestID &&
        payment.merchantRequestId !== MerchantRequestID
      ) {
        throw new Error("MERCHANT_REQUEST_MISMATCH");
      }

      payment.resultCode = ResultCode;
      payment.resultDescription = ResultDesc || "";

      payment.callbackPayload = {
        resultCode: ResultCode,
        resultDescription: ResultDesc || "",
        amount: amount ?? null,
        phoneNumber: phoneNumber ? String(phoneNumber) : "",
        mpesaReceiptNumber: mpesaReceiptNumber || "",
        transactionDate: transactionDate || null,
        queryVerified: Boolean(queryResult),
      };

      if (Number(ResultCode) !== 0) {
        payment.status = "failed";
        payment.failedAt = new Date();

        await payment.save({ session });

        await PharmacyOrder.findOneAndUpdate(
          {
            _id: payment.order,
            paymentStatus: { $ne: "paid" },
          },
          {
            $set: {
              paymentStatus: "failed",
            },
          },
          { session },
        );

        return;
      }

      const amountMatches =
        amount !== undefined && Number(amount) === Number(payment.amount);

      const phoneMatches =
        phoneNumber !== undefined &&
        String(phoneNumber) === String(payment.phoneNumber);

      if (!amountMatches || !phoneMatches || !mpesaReceiptNumber) {
        payment.status = "failed";
        payment.failedAt = new Date();
        payment.resultDescription = "Payment details could not be verified.";

        await payment.save({ session });
        return;
      }

      const order = await PharmacyOrder.findById(payment.order).session(
        session,
      );

      if (!order) {
        throw new Error("ORDER_NOT_FOUND");
      }

      if (Number(order.totalAmount) !== Number(payment.amount)) {
        payment.status = "failed";
        payment.failedAt = new Date();
        payment.resultDescription =
          "Payment amount does not match the order amount.";

        await payment.save({ session });
        return;
      }

      payment.status = "successful";
      payment.mpesaReceiptNumber = String(mpesaReceiptNumber);
      payment.phoneNumber = String(phoneNumber);
      payment.completedAt = new Date();

      await payment.save({ session });

      order.paymentStatus = "paid";
      order.paymentReference = String(mpesaReceiptNumber);
      order.paidAt = new Date();

      await order.save({ session });
    });

    return res.status(200).json({
      success: true,
      message: "M-Pesa callback processed.",
    });
  } catch (error) {
    console.error("M-Pesa callback processing error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to process M-Pesa callback.",
    });
  } finally {
    await session.endSession();
  }
};
