import mongoose from "mongoose";
// import { initiateMpesaStkPush, queryMpesaStkPush } from "../schemas.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyPayment from "../models/pharmacyPayment.model.js";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import PharmacyRefund from "../models/pharmacyRefund.model.js";
import {
  initiateMpesaStkPush,
  queryMpesaStkPush,
  initiateMpesaReversal,
} from "../utils/mpesa.js";
import {
  createPharmacyRefundSchema,
  initiatePaymentSchema,
} from "../schemas.js";
const createOrderError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

// Convert M-Pesa TransactionDate (Nairobi UTC+3) into a UTC Date.
const parseMpesaTransactionDate = (value) => {
  if (value === undefined || value === null) {
    return null;
  }

  const dateString = String(value);

  if (!/^\d{14}$/.test(dateString)) {
    return null;
  }

  const year = Number(dateString.slice(0, 4));
  const month = Number(dateString.slice(4, 6));
  const day = Number(dateString.slice(6, 8));
  const hour = Number(dateString.slice(8, 10));
  const minute = Number(dateString.slice(10, 12));
  const second = Number(dateString.slice(12, 14));

  const isValidDate =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59;

  if (!isValidDate) {
    return null;
  }

  const nairobiTimestamp = Date.UTC(year, month - 1, day, hour, minute, second);

  // Reject invalid calendar dates such as February 30.
  const checkDate = new Date(nairobiTimestamp);

  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day ||
    checkDate.getUTCHours() !== hour ||
    checkDate.getUTCMinutes() !== minute ||
    checkDate.getUTCSeconds() !== second
  ) {
    return null;
  }

  // Nairobi is UTC+3, so subtract three hours to obtain UTC.
  return new Date(nairobiTimestamp - 3 * 60 * 60 * 1000);
};

const getPaymentPagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 10),
  );

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

const allowedPaymentStatuses = [
  "pending",
  "processing",
  "successful",
  "failed",
  "cancelled",
  "refunded",
];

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

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An active payment already exists for this order.",
      });
    }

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

    if (
      !callback ||
      !callback.CheckoutRequestID ||
      callback.ResultCode === undefined ||
      callback.ResultCode === null
    ) {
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
    const transactionDateValue = getMetadataValue("TransactionDate");

    const transactionDate = transactionDateValue
      ? parseMpesaTransactionDate(transactionDateValue)
      : null;

    const isSuccessful = Number(ResultCode) === 0;

    let callbackResult = "processed";

    await session.withTransaction(async () => {
      const payment = await PharmacyPayment.findOne({
        checkoutRequestId: CheckoutRequestID,
      }).session(session);

      if (!payment) {
        throw new Error("PAYMENT_NOT_FOUND");
      }

      // Ignore duplicate callbacks for terminal payments.
      if (
        ["successful", "failed", "refunded", "cancelled"].includes(
          payment.status,
        )
      ) {
        callbackResult = "already_processed";
        return;
      }

      // Verify the merchant request ID.
      if (
        !MerchantRequestID ||
        !payment.merchantRequestId ||
        payment.merchantRequestId !== MerchantRequestID
      ) {
        throw new Error("MERCHANT_REQUEST_MISMATCH");
      }

      // Persist the callback details before processing its outcome.
      payment.resultCode = Number(ResultCode);
      payment.resultDescription = ResultDesc || "";

      payment.callbackPayload = {
        checkoutRequestId: CheckoutRequestID,
        merchantRequestId: MerchantRequestID,
        resultCode: Number(ResultCode),
        resultDescription: ResultDesc || "",
        amount: amount ?? null,
        phoneNumber: phoneNumber ? String(phoneNumber) : "",
        mpesaReceiptNumber: mpesaReceiptNumber
          ? String(mpesaReceiptNumber)
          : "",
        transactionDate: transactionDateValue || null,
        receivedAt: new Date(),
      };

      // Safaricom reported an unsuccessful payment.
      if (!isSuccessful) {
        payment.status = "failed";
        payment.failedAt = new Date();

        await payment.save({ session });

        const order = await PharmacyOrder.findOne({
          _id: payment.order,
          paymentStatus: { $ne: "paid" },
        }).session(session);

        if (order) {
          order.paymentStatus = "failed";
          await order.save({ session });
        }

        return;
      }

      // Validate all required successful-payment metadata.
      const amountMatches =
        amount !== undefined &&
        Number.isFinite(Number(amount)) &&
        Number(amount) === Number(payment.amount);

      const phoneMatches =
        phoneNumber !== undefined &&
        String(phoneNumber) === String(payment.phoneNumber);

      const validReceipt =
        typeof mpesaReceiptNumber === "string" &&
        mpesaReceiptNumber.trim().length > 0;

      const validTransactionDate =
        transactionDate instanceof Date &&
        Number.isFinite(transactionDate.getTime());

      if (
        !amountMatches ||
        !phoneMatches ||
        !validReceipt ||
        !validTransactionDate
      ) {
        payment.resultDescription =
          "Successful callback received, but payment details could not be verified.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      const order = await PharmacyOrder.findById(payment.order).session(
        session,
      );

      if (!order) {
        payment.resultDescription =
          "Successful callback received, but the associated order was not found.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      // Verify that the payment amount matches the original order.
      if (Number(order.totalAmount) !== Number(payment.amount)) {
        payment.resultDescription =
          "Payment amount does not match the order amount.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      // Do not overwrite an order already paid by another transaction.
      if (
        order.paymentStatus === "paid" &&
        order.paymentReference !== String(mpesaReceiptNumber).trim()
      ) {
        payment.resultDescription =
          "Order is already marked as paid using another transaction.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      // All checks passed. Confirm payment and update the order.
      payment.status = "successful";
      payment.mpesaReceiptNumber = String(mpesaReceiptNumber).trim();
      payment.phoneNumber = String(phoneNumber);
      payment.transactionDate = transactionDate;
      payment.completedAt = new Date();

      payment.callbackPayload.verificationStatus = "verified";

      await payment.save({ session });

      order.paymentStatus = "paid";
      order.paymentReference = String(mpesaReceiptNumber).trim();
      order.paidAt = new Date();

      await order.save({ session });
    });

    return res.status(200).json({
      success: true,
      message:
        callbackResult === "already_processed"
          ? "M-Pesa callback was already processed."
          : callbackResult === "manual_review"
            ? "M-Pesa callback received. Payment requires manual verification."
            : "M-Pesa callback processed successfully.",
      result: callbackResult,
    });
  } catch (error) {
    console.error("M-Pesa callback error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process M-Pesa callback.",
    });
  } finally {
    await session.endSession();
  }
};

export const reconcilePharmacyPayment = async (req, res) => {
  let session;

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can reconcile their pharmacy payments.",
      });
    }

    const { paymentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy payment ID.",
      });
    }

    const payment = await PharmacyPayment.findOne({
      _id: paymentId,
      patient: req.user._id,
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy payment not found.",
      });
    }

    if (payment.status === "successful") {
      return res.status(200).json({
        success: true,
        message: "This payment has already been confirmed.",
        payment,
      });
    }

    if (!["pending", "processing"].includes(payment.status)) {
      return res.status(409).json({
        success: false,
        message: `This payment cannot be reconciled because its status is ${payment.status}.`,
      });
    }

    if (!payment.checkoutRequestId) {
      return res.status(400).json({
        success: false,
        message: "This payment does not have a CheckoutRequestID.",
      });
    }

    // Independently query Safaricom using the stored CheckoutRequestID.
    let queryResult;

    try {
      queryResult = await queryMpesaStkPush(payment.checkoutRequestId);
    } catch (error) {
      console.error("M-Pesa reconciliation query error:", error.message);

      return res.status(502).json({
        success: false,
        message:
          "Unable to verify this payment with Safaricom. Please try again.",
      });
    }

    if (queryResult?.CheckoutRequestID !== payment.checkoutRequestId) {
      return res.status(502).json({
        success: false,
        message: "Safaricom returned a mismatched transaction reference.",
      });
    }

    if (
      !payment.merchantRequestId ||
      !queryResult.MerchantRequestID ||
      payment.merchantRequestId !== queryResult.MerchantRequestID
    ) {
      return res.status(409).json({
        success: false,
        message: "The M-Pesa merchant request reference does not match.",
      });
    }

    if (
      queryResult.ResponseCode !== undefined &&
      String(queryResult.ResponseCode) !== "0"
    ) {
      return res.status(502).json({
        success: false,
        message: "Safaricom could not accept the transaction query.",
      });
    }

    // An accepted query is not necessarily a completed payment.
    if (
      queryResult.ResultCode === undefined ||
      queryResult.ResultCode === null ||
      queryResult.ResultCode === ""
    ) {
      return res.status(200).json({
        success: true,
        message: "Payment is still awaiting confirmation from Safaricom.",
        paymentStatus: payment.status,
        resultDescription:
          queryResult.ResultDesc ||
          queryResult.ResponseDescription ||
          "Transaction is still being processed.",
      });
    }

    const resultCode = Number(queryResult.ResultCode);

    if (!Number.isFinite(resultCode)) {
      return res.status(502).json({
        success: false,
        message: "Safaricom returned an invalid transaction result.",
      });
    }

    session = await mongoose.startSession();

    let reconciliationResult;

    await session.withTransaction(async () => {
      const currentPayment = await PharmacyPayment.findOne({
        _id: payment._id,
        patient: req.user._id,
      }).session(session);

      if (!currentPayment) {
        throw new Error("PAYMENT_NOT_FOUND");
      }

      // Protect against duplicate reconciliation or callback processing.
      if (currentPayment.status === "successful") {
        reconciliationResult = {
          status: "successful",
          message: "This payment has already been confirmed.",
        };

        return;
      }

      if (!["pending", "processing"].includes(currentPayment.status)) {
        throw new Error("PAYMENT_STATUS_CHANGED");
      }

      const order = await PharmacyOrder.findOne({
        _id: currentPayment.order,
        patient: req.user._id,
      }).session(session);

      if (!order) {
        throw new Error("ORDER_NOT_FOUND");
      }

      currentPayment.resultCode = resultCode;
      currentPayment.resultDescription = queryResult.ResultDesc || "";

      if (resultCode !== 0) {
        currentPayment.status = "failed";
        currentPayment.failedAt = new Date();

        await currentPayment.save({ session });

        if (order.paymentStatus !== "paid") {
          order.paymentStatus = "failed";
          await order.save({ session });
        }

        reconciliationResult = {
          status: "failed",
          message:
            queryResult.ResultDesc ||
            "Safaricom confirmed that the payment was unsuccessful.",
        };

        return;
      }

      // Verify the recorded payment amount against the original order.
      if (
        !Number.isFinite(Number(currentPayment.amount)) ||
        Number(currentPayment.amount) <= 0 ||
        Number(currentPayment.amount) !== Number(order.totalAmount)
      ) {
        throw new Error("PAYMENT_AMOUNT_MISMATCH");
      }

      // Require a receipt from Safaricom or an earlier verified callback.
      const receiptNumber = String(
        queryResult.MpesaReceiptNumber ||
          currentPayment.mpesaReceiptNumber ||
          "",
      ).trim();

      if (!receiptNumber) {
        throw new Error("MPESA_RECEIPT_MISSING");
      }

      // Do not overwrite an order paid using another transaction.
      if (
        order.paymentStatus === "paid" &&
        order.paymentReference !== receiptNumber
      ) {
        throw new Error("ORDER_ALREADY_PAID");
      }

      currentPayment.mpesaReceiptNumber = receiptNumber;
      currentPayment.status = "successful";
      currentPayment.completedAt = new Date();

      await currentPayment.save({ session });

      order.paymentStatus = "paid";
      order.paymentReference = receiptNumber;
      order.paidAt = new Date();

      await order.save({ session });

      reconciliationResult = {
        status: "successful",
        message: "M-Pesa payment successfully reconciled.",
      };
    });

    const updatedPayment = await PharmacyPayment.findById(payment._id);

    return res.status(200).json({
      success: true,
      message: reconciliationResult.message,
      payment: updatedPayment,
    });
  } catch (error) {
    console.error("Pharmacy payment reconciliation error:", error);

    const knownErrors = {
      PAYMENT_NOT_FOUND: {
        status: 404,
        message: "Pharmacy payment not found.",
      },
      PAYMENT_STATUS_CHANGED: {
        status: 409,
        message: "Payment status changed. Please retrieve the payment again.",
      },
      ORDER_NOT_FOUND: {
        status: 404,
        message: "Associated pharmacy order not found.",
      },
      PAYMENT_AMOUNT_MISMATCH: {
        status: 409,
        message: "Payment amount does not match the pharmacy order.",
      },
      MPESA_RECEIPT_MISSING: {
        status: 409,
        message:
          "Safaricom confirmed payment, but no receipt number is available yet. The payment has not been marked as successful. Please try reconciliation again.",
      },
      ORDER_ALREADY_PAID: {
        status: 409,
        message:
          "This order is already marked as paid using another transaction.",
      },
    };

    const knownError = knownErrors[error.message];

    return res.status(knownError?.status || 500).json({
      success: false,
      message: knownError?.message || "Unable to reconcile pharmacy payment.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

export const getPatientPharmacyPayments = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their pharmacy payment history.",
      });
    }

    const { page, limit, skip } = getPaymentPagination(req.query);
    const filter = {
      patient: req.user._id,
    };

    if (req.query.status) {
      if (!allowedPaymentStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const [payments, total] = await Promise.all([
      PharmacyPayment.find(filter)
        .populate("order", "orderNumber status paymentStatus")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      PharmacyPayment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      payments,
    });
  } catch (error) {
    console.error("Get patient pharmacy payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pharmacy payment history.",
    });
  }
};

export const getPatientPharmacyPayment = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their pharmacy payment details.",
      });
    }

    const { paymentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy payment ID.",
      });
    }

    const payment = await PharmacyPayment.findOne({
      _id: paymentId,
      patient: req.user._id,
    })
      .populate(
        "order",
        "orderNumber status paymentStatus items totalAmount currency deliveryMethod",
      )
      .populate("pharmacy", "pharmacyName phone email address")
      .lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy payment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      payment,
    });
  } catch (error) {
    console.error("Get patient pharmacy payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pharmacy payment details.",
    });
  }
};

export const getPharmacyReceivedPayments = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can view received payments.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const { page, limit, skip } = getPaymentPagination(req.query);

    const filter = {
      pharmacy: pharmacy._id,
    };

    if (req.query.status) {
      if (!allowedPaymentStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const [payments, total] = await Promise.all([
      PharmacyPayment.find(filter)
        .populate("order", "orderNumber status paymentStatus")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      PharmacyPayment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      payments,
    });
  } catch (error) {
    console.error("Get pharmacy received payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pharmacy received payments.",
    });
  }
};

export const getPharmacyPaymentStatistics = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can view payment statistics.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const [statistics] = await PharmacyPayment.aggregate([
      {
        $match: {
          pharmacy: pharmacy._id,
        },
      },
      {
        $group: {
          _id: null,

          totalPayments: {
            $sum: 1,
          },

          successfulPayments: {
            $sum: {
              $cond: [{ $eq: ["$status", "successful"] }, 1, 0],
            },
          },

          pendingProcessingPayments: {
            $sum: {
              $cond: [{ $in: ["$status", ["pending", "processing"]] }, 1, 0],
            },
          },

          failedPayments: {
            $sum: {
              $cond: [{ $eq: ["$status", "failed"] }, 1, 0],
            },
          },

          totalSuccessfulAmount: {
            $sum: {
              $cond: [{ $eq: ["$status", "successful"] }, "$amount", 0],
            },
          },
        },
      },
    ]);

    const paymentsByMethod = await PharmacyPayment.aggregate([
      {
        $match: {
          pharmacy: pharmacy._id,
        },
      },
      {
        $group: {
          _id: "$paymentMethod",

          totalPayments: {
            $sum: 1,
          },

          successfulPayments: {
            $sum: {
              $cond: [{ $eq: ["$status", "successful"] }, 1, 0],
            },
          },

          successfulAmount: {
            $sum: {
              $cond: [{ $eq: ["$status", "successful"] }, "$amount", 0],
            },
          },
        },
      },
      {
        $sort: {
          _id: 1,
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      statistics: {
        totalPayments: statistics?.totalPayments || 0,
        successfulPayments: statistics?.successfulPayments || 0,
        pendingProcessingPayments: statistics?.pendingProcessingPayments || 0,
        failedPayments: statistics?.failedPayments || 0,
        totalSuccessfulAmount: statistics?.totalSuccessfulAmount || 0,
        currency: "KES",
        paymentsByMethod: paymentsByMethod.map((item) => ({
          paymentMethod: item._id,
          totalPayments: item.totalPayments,
          successfulPayments: item.successfulPayments,
          successfulAmount: item.successfulAmount,
        })),
      },
    });
  } catch (error) {
    console.error("Get pharmacy payment statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pharmacy payment statistics.",
    });
  }
};

export const createPatientPharmacyRefund = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can request pharmacy payment refunds.",
      });
    }

    const validation = createPharmacyRefundSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid refund request information.",
        errors: validation.error.flatten(),
      });
    }

    const { paymentId, reason } = validation.data;

    let refund;

    await session.withTransaction(async () => {
      const payment = await PharmacyPayment.findOne({
        _id: paymentId,
        patient: req.user._id,
      }).session(session);

      if (!payment) {
        throw createOrderError(404, "Pharmacy payment not found.");
      }

      if (payment.status !== "successful") {
        throw createOrderError(
          400,
          "Only successful payments can be submitted for a refund.",
        );
      }

      const existingRefund = await PharmacyRefund.findOne({
        payment: payment._id,
        status: {
          $in: ["pending", "approved", "processing"],
        },
      }).session(session);

      if (existingRefund) {
        throw createOrderError(
          409,
          "An active refund request already exists for this payment.",
        );
      }

      const createdRefunds = await PharmacyRefund.create(
        [
          {
            payment: payment._id,
            order: payment.order,
            patient: payment.patient,
            pharmacy: payment.pharmacy,
            amount: payment.amount,
            currency: payment.currency,
            reason,
            status: "pending",
          },
        ],
        { session },
      );

      refund = createdRefunds[0];
    });

    return res.status(201).json({
      success: true,
      message: "Pharmacy refund request submitted successfully.",
      refund,
    });
  } catch (error) {
    console.error("Create pharmacy refund request error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An active refund request already exists for this payment.",
      });
    }

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : "Unable to submit pharmacy refund request.",
    });
  } finally {
    await session.endSession();
  }
};

export const getPharmacyRefundRequests = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can view refund requests.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      pharmacy: pharmacy._id,
    };

    const allowedStatuses = [
      "pending",
      "approved",
      "rejected",
      "processing",
      "completed",
      "failed",
      "cancelled",
    ];

    if (req.query.status) {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid refund status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const [refunds, total] = await Promise.all([
      PharmacyRefund.find(filter)
        .populate(
          "payment",
          "amount currency paymentMethod status mpesaReceiptNumber",
        )
        .populate("order", "orderNumber status paymentStatus")
        .populate("patient", "firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      PharmacyRefund.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      refunds,
    });
  } catch (error) {
    console.error("Get pharmacy refund requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pharmacy refund requests.",
    });
  }
};

export const reviewPharmacyRefundRequest = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can review refund requests.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const { action, reviewNote } = req.body;

    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be approve or reject.",
      });
    }

    if (
      reviewNote !== undefined &&
      (typeof reviewNote !== "string" || reviewNote.trim().length > 1000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Review note cannot exceed 1000 characters.",
      });
    }

    let updatedRefund;

    await session.withTransaction(async () => {
      const refund = await PharmacyRefund.findOne({
        _id: req.params.refundId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!refund) {
        throw createOrderError(404, "Refund request not found.");
      }

      if (refund.status !== "pending") {
        throw createOrderError(
          400,
          "Only pending refund requests can be reviewed.",
        );
      }

      refund.status = action === "approve" ? "approved" : "rejected";
      refund.reviewedBy = req.user._id;
      refund.reviewedAt = new Date();
      refund.reviewNote = reviewNote?.trim() || null;

      await refund.save({ session });

      updatedRefund = refund;
    });

    return res.status(200).json({
      success: true,
      message: `Refund request ${action}d successfully.`,
      refund: updatedRefund,
    });
  } catch (error) {
    console.error("Review pharmacy refund request error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to review refund request.",
    });
  } finally {
    await session.endSession();
  }
};

export const processPharmacyRefund = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      throw createOrderError(
        403,
        "Only pharmacies can process refund requests.",
      );
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.refundId)) {
      throw createOrderError(400, "Invalid refund ID.");
    }

    let reversalRequest;

    await session.withTransaction(async () => {
      const pharmacyProfile = await ChemistProfile.findOne({
        user: req.user._id,
      }).session(session);

      if (!pharmacyProfile || !pharmacyProfile.isVerified) {
        throw createOrderError(403, "A verified pharmacy profile is required.");
      }

      const refund = await PharmacyRefund.findOne({
        _id: req.params.refundId,
        pharmacy: pharmacyProfile._id,
      }).session(session);

      if (!refund) {
        throw createOrderError(404, "Refund request not found.");
      }

      if (refund.status !== "approved") {
        throw createOrderError(
          400,
          "Only approved refund requests can be processed.",
        );
      }

      const payment = await PharmacyPayment.findById(refund.payment).session(
        session,
      );

      if (
        !payment ||
        payment.paymentMethod !== "mpesa" ||
        payment.status !== "successful" ||
        !payment.mpesaReceiptNumber
      ) {
        throw createOrderError(
          400,
          "A successful M-Pesa payment with a receipt number is required.",
        );
      }

      if (Number(refund.amount) !== Number(payment.amount)) {
        throw createOrderError(
          400,
          "Only full refunds matching the original payment amount are supported.",
        );
      }

      const order = await PharmacyOrder.findById(refund.order).session(session);

      if (!order || order.paymentStatus !== "paid") {
        throw createOrderError(
          400,
          "The original order must have a paid status.",
        );
      }

      // Reserve this refund for processing before contacting Daraja.
      refund.status = "processing";
      refund.reversalRequestedAt = new Date();
      refund.reversalCallbackPayload = null;
      refund.reversalTimeoutPayload = null;
      refund.reversalResultCode = null;
      refund.reversalResultDescription = "";

      await refund.save({ session });

      reversalRequest = {
        refundId: refund._id,
        transactionId: payment.mpesaReceiptNumber,
        amount: refund.amount,
      };
    });

    if (!reversalRequest) {
      throw createOrderError(500, "Unable to prepare the reversal request.");
    }

    let darajaResponse;

    try {
      darajaResponse = await initiateMpesaReversal({
        transactionId: reversalRequest.transactionId,
        amount: reversalRequest.amount,
        remarks: "Pharmacy order refund",
        occasion: `Refund ${String(reversalRequest.refundId)}`,
      });
    } catch (error) {
      console.error("Daraja reversal initiation error:", error);

      // Do not automatically reset the refund to approved.
      // A network failure may occur after Daraja accepts the request.
      return res.status(202).json({
        success: false,
        uncertain: true,
        message:
          "The reversal request could not be confirmed. The refund remains processing. Do not retry until its status has been verified.",
      });
    }

    if (
      String(darajaResponse.ResponseCode) !== "0" ||
      !darajaResponse.OriginatorConversationID ||
      !darajaResponse.ConversationID
    ) {
      console.error("Daraja reversal response:", darajaResponse);

      return res.status(202).json({
        success: false,
        uncertain: true,
        message:
          "Daraja did not return a complete reversal acknowledgement. The refund remains processing and requires verification.",
      });
    }

    const updatedRefund = await PharmacyRefund.findOneAndUpdate(
      {
        _id: reversalRequest.refundId,
        status: "processing",
        reversalOriginatorConversationId: null,
        reversalConversationId: null,
      },
      {
        $set: {
          reversalOriginatorConversationId:
            darajaResponse.OriginatorConversationID,
          reversalConversationId: darajaResponse.ConversationID,
          reversalResultDescription: darajaResponse.ResponseDescription || "",
        },
      },
      { new: true },
    );

    if (!updatedRefund) {
      console.error(
        "Could not save Daraja reversal identifiers:",
        darajaResponse,
      );

      return res.status(202).json({
        success: false,
        uncertain: true,
        message:
          "Daraja accepted the reversal, but its identifiers could not be saved. Manual verification is required.",
      });
    }

    return res.status(200).json({
      success: true,
      message:
        "M-Pesa reversal request accepted. Awaiting Safaricom's result callback.",
      data: {
        refundId: updatedRefund._id,
        status: updatedRefund.status,
        originatorConversationId:
          updatedRefund.reversalOriginatorConversationId,
        conversationId: updatedRefund.reversalConversationId,
      },
    });
  } catch (error) {
    console.error("Process pharmacy refund error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to process pharmacy refund.",
    });
  } finally {
    await session.endSession();
  }
};

export const completePharmacyRefund = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can complete refunds.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const refundReference = req.body?.refundReference;

    if (
      typeof refundReference !== "string" ||
      !refundReference.trim() ||
      refundReference.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid refund transaction reference is required.",
      });
    }

    let updatedRefund;

    await session.withTransaction(async () => {
      const refund = await PharmacyRefund.findOne({
        _id: req.params.refundId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!refund) {
        throw createOrderError(404, "Refund request not found.");
      }

      if (refund.status !== "processing") {
        throw createOrderError(
          400,
          "Only processing refunds can be completed.",
        );
      }

      const payment = await PharmacyPayment.findById(refund.payment).session(
        session,
      );

      if (!payment) {
        throw createOrderError(404, "Associated payment not found.");
      }

      if (payment.status !== "successful") {
        throw createOrderError(
          400,
          "Only successful payments can be refunded.",
        );
      }

      if (Number(refund.amount) !== Number(payment.amount)) {
        throw createOrderError(
          400,
          "Refund amount must match the original payment amount.",
        );
      }

      const order = await PharmacyOrder.findById(refund.order).session(session);

      if (!order) {
        throw createOrderError(404, "Associated pharmacy order not found.");
      }

      if (order.paymentStatus !== "paid") {
        throw createOrderError(
          400,
          "The order must have paid status before its payment can be refunded.",
        );
      }

      const completedAt = new Date();

      refund.status = "completed";
      refund.refundReference = refundReference.trim();
      refund.completedAt = completedAt;

      payment.status = "refunded";
      payment.refundReference = refundReference.trim();
      payment.refundedAt = completedAt;

      order.paymentStatus = "refunded";

      await refund.save({ session });
      await payment.save({ session });
      await order.save({ session });

      updatedRefund = refund;
    });

    return res.status(200).json({
      success: true,
      message: "Refund completed successfully.",
      refund: updatedRefund,
    });
  } catch (error) {
    console.error("Complete pharmacy refund error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to complete pharmacy refund.",
    });
  } finally {
    await session.endSession();
  }
};

export const handleMpesaReversalResult = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const result = req.body?.Result;

    if (!result) {
      return res.status(400).json({
        success: false,
        message: "Invalid M-Pesa reversal callback.",
      });
    }

    const {
      OriginatorConversationID,
      ConversationID,
      ResultCode,
      ResultDesc,
      TransactionID,
    } = result;

    if (
      !OriginatorConversationID ||
      !ConversationID ||
      ResultCode === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "Incomplete M-Pesa reversal callback.",
      });
    }

    await session.withTransaction(async () => {
      const refund = await PharmacyRefund.findOne({
        reversalOriginatorConversationId: OriginatorConversationID,
        reversalConversationId: ConversationID,
      }).session(session);

      if (!refund) {
        throw createOrderError(404, "Matching reversal request was not found.");
      }

      // Idempotency: safely acknowledge duplicate callbacks.
      if (refund.status === "completed") {
        return;
      }

      if (refund.status !== "processing") {
        throw createOrderError(
          400,
          "Refund is not awaiting a reversal result.",
        );
      }

      refund.reversalCallbackPayload = req.body;
      refund.reversalResultCode = Number(ResultCode);
      refund.reversalResultDescription = ResultDesc || "";

      if (Number(ResultCode) !== 0) {
        refund.status = "failed";
        refund.failedAt = new Date();
        refund.failureReason = ResultDesc || "M-Pesa reversal failed.";

        await refund.save({ session });
        return;
      }

      if (typeof TransactionID !== "string" || !TransactionID.trim()) {
        throw createOrderError(
          400,
          "Successful reversal callback is missing its transaction reference.",
        );
      }

      const payment = await PharmacyPayment.findById(refund.payment).session(
        session,
      );

      if (!payment || payment.status !== "successful") {
        throw createOrderError(
          400,
          "Original payment is not eligible for refund completion.",
        );
      }

      if (Number(refund.amount) !== Number(payment.amount)) {
        throw createOrderError(
          400,
          "Refund amount does not match the original payment.",
        );
      }

      const order = await PharmacyOrder.findById(refund.order).session(session);

      if (!order || order.paymentStatus !== "paid") {
        throw createOrderError(
          400,
          "Original order payment is not eligible for refund completion.",
        );
      }

      const completedAt = new Date();

      refund.status = "completed";
      refund.refundReference = TransactionID.trim();
      refund.completedAt = completedAt;

      payment.status = "refunded";
      payment.refundReference = TransactionID.trim();
      refund.reversalTransactionId = TransactionID.trim();
      payment.refundedAt = completedAt;

      order.paymentStatus = "refunded";

      await refund.save({ session });
      await payment.save({ session });
      await order.save({ session });
    });

    return res.status(200).json({
      success: true,
      message: "M-Pesa reversal callback processed.",
    });
  } catch (error) {
    console.error("M-Pesa reversal result callback error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to process reversal callback.",
    });
  } finally {
    await session.endSession();
  }
};

export const handleMpesaReversalTimeout = async (req, res) => {
  try {
    const timeout = req.body?.Result;

    if (!timeout) {
      return res.status(400).json({
        success: false,
        message: "Invalid M-Pesa reversal timeout callback.",
      });
    }

    const { OriginatorConversationID, ConversationID } = timeout;

    if (!OriginatorConversationID || !ConversationID) {
      return res.status(400).json({
        success: false,
        message: "Incomplete M-Pesa reversal timeout callback.",
      });
    }

    const refund = await PharmacyRefund.findOne({
      reversalOriginatorConversationId: OriginatorConversationID,
      reversalConversationId: ConversationID,
    });

    if (!refund) {
      return res.status(200).json({
        success: true,
        message: "No matching reversal request found.",
      });
    }

    // A completed or failed reversal must not be overwritten.
    if (["completed", "failed"].includes(refund.status)) {
      return res.status(200).json({
        success: true,
        message: "Reversal is already in a terminal state.",
      });
    }

    if (refund.status === "processing") {
      refund.reversalTimeoutPayload = req.body;
      await refund.save();
    }

    return res.status(200).json({
      success: true,
      message: "M-Pesa reversal timeout callback recorded.",
    });
  } catch (error) {
    console.error("M-Pesa reversal timeout callback error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process reversal timeout callback.",
    });
  }
};
