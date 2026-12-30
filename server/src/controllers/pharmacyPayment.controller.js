import mongoose from "mongoose";
// import { initiateMpesaStkPush, queryMpesaStkPush } from "../schemas.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyPayment from "../models/pharmacyPayment.model.js";
import PharmacyMpesaCallback from "../models/pharmacyMpesaCallback.model.js";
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

const processPharmacyMpesaCallback = async (inboxId) => {
  const now = new Date();
  const staleProcessingTime = new Date(now.getTime() - 5 * 60 * 1000);

  const inbox = await PharmacyMpesaCallback.findOneAndUpdate(
    {
      _id: inboxId,
      $or: [
        { status: "pending" },
        {
          status: "processing",
          processingAt: { $lte: staleProcessingTime },
        },
      ],
    },
    {
      $set: {
        status: "processing",
        processingAt: now,
      },
    },
    { new: true },
  );

  if (!inbox) {
    const existing = await PharmacyMpesaCallback.findById(inboxId);

    return {
      result: existing?.status || "not_found",
    };
  }

  const callback = inbox.payload;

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

  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      // Reset this on every transaction attempt.
      callbackResult = "processed";

      const payment = await PharmacyPayment.findOne({
        checkoutRequestId: CheckoutRequestID,
      }).session(session);

      if (!payment) {
        callbackResult = "awaiting_payment";
        return;
      }

      if (
        ["successful", "failed", "refunded", "cancelled"].includes(
          payment.status,
        )
      ) {
        callbackResult = "already_processed";
        return;
      }

      if (
        !MerchantRequestID ||
        !payment.merchantRequestId ||
        payment.merchantRequestId !== MerchantRequestID
      ) {
        callbackResult = "manual_review";
        return;
      }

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

      const callbackAmount = Number(amount);
      const paymentAmount = Number(payment.amount);

      const amountMatches =
        amount !== undefined &&
        Number.isSafeInteger(callbackAmount) &&
        callbackAmount > 0 &&
        Number.isSafeInteger(paymentAmount) &&
        paymentAmount > 0 &&
        callbackAmount === paymentAmount;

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

      const orderAmount = Number(order.totalAmount);

      if (
        !Number.isSafeInteger(orderAmount) ||
        orderAmount <= 0 ||
        orderAmount !== paymentAmount
      ) {
        payment.resultDescription =
          "Payment amount does not match the order amount.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      const receiptNumber = String(mpesaReceiptNumber).trim();

      if (
        order.paymentStatus === "paid" &&
        order.paymentReference !== receiptNumber
      ) {
        payment.resultDescription =
          "Order is already marked as paid using another transaction.";

        payment.callbackPayload.verificationStatus = "manual-review";

        await payment.save({ session });

        callbackResult = "manual_review";
        return;
      }

      payment.status = "successful";
      payment.mpesaReceiptNumber = receiptNumber;
      payment.phoneNumber = String(phoneNumber);
      payment.transactionDate = transactionDate;
      payment.completedAt = new Date();
      payment.callbackPayload.verificationStatus = "verified";

      await payment.save({ session });

      order.paymentStatus = "paid";
      order.paymentReference = receiptNumber;
      order.paidAt = new Date();

      await order.save({ session });
    });

    if (callbackResult === "awaiting_payment") {
      await PharmacyMpesaCallback.updateOne(
        { _id: inbox._id, status: "processing" },
        {
          $set: {
            status: "pending",
            processingAt: null,
          },
        },
      );

      const paymentNowExists = await PharmacyPayment.exists({
        checkoutRequestId: CheckoutRequestID,
        merchantRequestId: MerchantRequestID,
      });

      if (paymentNowExists) {
        return await processPharmacyMpesaCallback(inbox._id);
      }

      return { result: "awaiting_payment" };
    }

    const finalStatus =
      callbackResult === "manual_review" ? "manual_review" : "processed";

    await PharmacyMpesaCallback.updateOne(
      { _id: inbox._id, status: "processing" },
      {
        $set: {
          status: finalStatus,
          processedAt: new Date(),
          processingAt: null,
        },
      },
    );

    return { result: callbackResult };
  } catch (error) {
    await PharmacyMpesaCallback.updateOne(
      { _id: inbox._id, status: "processing" },
      {
        $set: {
          status: "pending",
          processingAt: null,
        },
      },
    ).catch((resetError) => {
      console.error("Failed to release M-Pesa callback:", resetError);
    });

    throw error;
  } finally {
    await session.endSession();
  }
};

let pharmacyMpesaCallbackRecoveryRunning = false;

export const recoverPendingPharmacyMpesaCallbacks = async () => {
  if (pharmacyMpesaCallbackRecoveryRunning) {
    return;
  }

  pharmacyMpesaCallbackRecoveryRunning = true;

  try {
    const staleProcessingTime = new Date(Date.now() - 5 * 60 * 1000);

    const pendingCallbacks = await PharmacyMpesaCallback.find({
      $or: [
        { status: "pending" },
        {
          status: "processing",
          processingAt: { $lte: staleProcessingTime },
        },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(50)
      .select("_id")
      .lean();

    for (const callback of pendingCallbacks) {
      try {
        const result = await processPharmacyMpesaCallback(callback._id);

        console.log("M-Pesa callback recovery:", {
          callbackId: callback._id,
          result: result.result,
        });
      } catch (error) {
        console.error("M-Pesa callback recovery failed:", {
          callbackId: callback._id,
          message: error.message,
        });
      }
    }
  } catch (error) {
    console.error("M-Pesa callback recovery service error:", error);
  } finally {
    pharmacyMpesaCallbackRecoveryRunning = false;
  }
};

export const initiatePharmacyPayment = async (req, res) => {
  let payment;
  let stkRequestAttempted = false;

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

      const amount = Number(order.totalAmount);

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw createOrderError(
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
            amount,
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

    // Safaricom may accept the request even if its response is lost.
    // Never automatically mark the payment failed after this point.
    stkRequestAttempted = true;

    const stkResponse = await initiateMpesaStkPush({
      phoneNumber,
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

    // Persist Safaricom references before reporting successful initiation.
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
        new: true,
        runValidators: true,
      },
    );

    if (!updatedPayment) {
      throw new Error(
        "Safaricom may have accepted the request, but its transaction references could not be saved. Payment requires reconciliation.",
      );
    }

    // Recover a callback that arrived before Safaricom references were saved.
    // Search by CheckoutRequestID alone so the processor can flag
    // a merchant-reference mismatch for manual review.
    const pendingCallback = await PharmacyMpesaCallback.findOne({
      checkoutRequestId: updatedPayment.checkoutRequestId,
      status: "pending",
    });

    if (pendingCallback) {
      try {
        const callbackProcessingResult = await processPharmacyMpesaCallback(
          pendingCallback._id,
        );

        console.log("Early M-Pesa callback recovery:", {
          paymentId: updatedPayment._id,
          checkoutRequestId: updatedPayment.checkoutRequestId,
          result: callbackProcessingResult.result,
        });
      } catch (callbackError) {
        // Payment initiation remains successful. The callback can be retried.
        console.error("Early M-Pesa callback recovery failed:", callbackError);
      }
    }

    // Reload because callback recovery may already have completed the payment.
    const finalPayment = await PharmacyPayment.findById(updatedPayment._id);

    return res.status(200).json({
      success: true,
      message: "M-Pesa payment request initiated successfully.",
      payment: {
        id: finalPayment._id,
        order: finalPayment.order,
        amount: finalPayment.amount,
        currency: finalPayment.currency,
        phoneNumber: finalPayment.phoneNumber,
        status: finalPayment.status,
        merchantRequestId: finalPayment.merchantRequestId,
        checkoutRequestId: finalPayment.checkoutRequestId,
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

    // Only mark failed when the STK request was never attempted.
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

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : stkRequestAttempted
          ? "The M-Pesa request may have been accepted. Do not initiate another payment. Check payment status or reconcile this transaction."
          : "Unable to initiate pharmacy payment.",
      paymentId: payment?._id || null,
      requiresReconciliation: stkRequestAttempted,
    });
  } finally {
    await session.endSession();
  }
};

export const handleMpesaCallback = async (req, res) => {
  try {
    const callback = req.body?.Body?.stkCallback;

    if (
      !callback ||
      typeof callback.CheckoutRequestID !== "string" ||
      !callback.CheckoutRequestID.trim() ||
      typeof callback.MerchantRequestID !== "string" ||
      !callback.MerchantRequestID.trim() ||
      callback.ResultCode === undefined ||
      callback.ResultCode === null ||
      !/^-?\d+$/.test(String(callback.ResultCode)) ||
      !Number.isSafeInteger(Number(callback.ResultCode))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid M-Pesa callback payload.",
      });
    }

    const metadataItems = callback.CallbackMetadata?.Item ?? [];

    if (
      !Array.isArray(metadataItems) ||
      metadataItems.length > 20 ||
      metadataItems.some(
        (item) =>
          !item ||
          typeof item !== "object" ||
          Array.isArray(item) ||
          typeof item.Name !== "string" ||
          !item.Name.trim(),
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid M-Pesa callback metadata.",
      });
    }

    // Store only metadata fields used by our payment verification.
    // Unknown but structurally valid Safaricom fields are ignored.
    const allowedMetadataNames = [
      "Amount",
      "MpesaReceiptNumber",
      "PhoneNumber",
      "TransactionDate",
    ];

    const safeMetadataItems = metadataItems
      .filter((item) => allowedMetadataNames.includes(item.Name))
      .map((item) => ({
        Name: item.Name,
        Value:
          typeof item.Value === "string" || typeof item.Value === "number"
            ? item.Value
            : null,
      }));

    const safeCallback = {
      CheckoutRequestID: callback.CheckoutRequestID.trim(),
      MerchantRequestID: callback.MerchantRequestID.trim(),
      ResultCode: Number(callback.ResultCode),
      ResultDesc:
        typeof callback.ResultDesc === "string"
          ? callback.ResultDesc.slice(0, 500)
          : "",
      CallbackMetadata: {
        Item: safeMetadataItems,
      },
    };

    let inbox;

    try {
      inbox = await PharmacyMpesaCallback.findOneAndUpdate(
        {
          checkoutRequestId: safeCallback.CheckoutRequestID,
        },
        {
          $setOnInsert: {
            checkoutRequestId: safeCallback.CheckoutRequestID,
            merchantRequestId: safeCallback.MerchantRequestID,
            payload: safeCallback,
            status: "pending",
            processingAt: null,
            processedAt: null,
          },
        },
        {
          new: true,
          upsert: true,
          setDefaultsOnInsert: true,
          runValidators: true,
        },
      );
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }

      inbox = await PharmacyMpesaCallback.findOne({
        checkoutRequestId: safeCallback.CheckoutRequestID,
      });
    }

    if (!inbox) {
      throw new Error("Unable to persist M-Pesa callback.");
    }

    // Never overwrite the original callback payload on duplicates.
    if (inbox.merchantRequestId !== safeCallback.MerchantRequestID) {
      console.error("M-Pesa callback reference mismatch:", {
        checkoutRequestId: safeCallback.CheckoutRequestID,
        storedMerchantRequestId: inbox.merchantRequestId,
        receivedMerchantRequestId: safeCallback.MerchantRequestID,
      });

      return res.status(200).json({
        success: true,
        message:
          "Callback reference mismatch detected. The original callback was retained for verification.",
        result: "manual_review",
      });
    }

    const processingResult = await processPharmacyMpesaCallback(inbox._id);

    if (processingResult.result === "awaiting_payment") {
      return res.status(200).json({
        success: true,
        message:
          "Callback securely stored. Payment references are not yet available; processing will be retried.",
        result: "pending",
      });
    }

    if (
      processingResult.result === "processing" ||
      processingResult.result === "pending"
    ) {
      return res.status(200).json({
        success: true,
        message: "Callback is queued for processing.",
        result: "pending",
      });
    }

    if (processingResult.result === "manual_review") {
      return res.status(200).json({
        success: true,
        message: "Callback received. The payment requires manual verification.",
        result: "manual_review",
      });
    }

    return res.status(200).json({
      success: true,
      message:
        processingResult.result === "already_processed"
          ? "M-Pesa callback was already processed."
          : "M-Pesa callback processed successfully.",
      result: processingResult.result,
    });
  } catch (error) {
    console.error("M-Pesa callback error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to persist or process M-Pesa callback.",
    });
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

    if (
      typeof payment.checkoutRequestId !== "string" ||
      !payment.checkoutRequestId.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "This payment does not have a valid CheckoutRequestID.",
      });
    }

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

    if (
      !queryResult ||
      queryResult.CheckoutRequestID !== payment.checkoutRequestId
    ) {
      return res.status(502).json({
        success: false,
        message: "Safaricom returned a mismatched transaction reference.",
      });
    }

    if (
      typeof payment.merchantRequestId !== "string" ||
      !payment.merchantRequestId.trim() ||
      typeof queryResult.MerchantRequestID !== "string" ||
      queryResult.MerchantRequestID !== payment.merchantRequestId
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

    const resultCodeText = String(queryResult.ResultCode);

    if (!/^-?\d+$/.test(resultCodeText)) {
      return res.status(502).json({
        success: false,
        message: "Safaricom returned an invalid transaction result.",
      });
    }

    const resultCode = Number(resultCodeText);

    if (!Number.isSafeInteger(resultCode)) {
      return res.status(502).json({
        success: false,
        message: "Safaricom returned an invalid transaction result.",
      });
    }

    session = await mongoose.startSession();

    let reconciliationResult;

    await session.withTransaction(async () => {
      reconciliationResult = null;

      const currentPayment = await PharmacyPayment.findOne({
        _id: payment._id,
        patient: req.user._id,
      }).session(session);

      if (!currentPayment) {
        throw new Error("PAYMENT_NOT_FOUND");
      }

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

      if (
        currentPayment.checkoutRequestId !== payment.checkoutRequestId ||
        currentPayment.merchantRequestId !== payment.merchantRequestId
      ) {
        throw new Error("PAYMENT_REFERENCES_CHANGED");
      }

      const order = await PharmacyOrder.findOne({
        _id: currentPayment.order,
        patient: req.user._id,
      }).session(session);

      if (!order) {
        throw new Error("ORDER_NOT_FOUND");
      }

      currentPayment.resultCode = resultCode;
      currentPayment.resultDescription =
        typeof queryResult.ResultDesc === "string"
          ? queryResult.ResultDesc.slice(0, 500)
          : "";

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
            currentPayment.resultDescription ||
            "Safaricom confirmed that the payment was unsuccessful.",
        };

        return;
      }

      const paymentAmount = Number(currentPayment.amount);
      const orderAmount = Number(order.totalAmount);

      if (
        !Number.isSafeInteger(paymentAmount) ||
        paymentAmount <= 0 ||
        !Number.isSafeInteger(orderAmount) ||
        orderAmount <= 0 ||
        paymentAmount !== orderAmount
      ) {
        throw new Error("PAYMENT_AMOUNT_MISMATCH");
      }

      const receiptNumber = String(
        queryResult.MpesaReceiptNumber ||
          currentPayment.mpesaReceiptNumber ||
          "",
      ).trim();

      if (!receiptNumber) {
        throw new Error("MPESA_RECEIPT_MISSING");
      }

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
      PAYMENT_REFERENCES_CHANGED: {
        status: 409,
        message:
          "Payment transaction references changed. Please retry reconciliation.",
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

      if (payment.paymentMethod !== "mpesa") {
        throw createOrderError(
          400,
          "Only M-Pesa payments currently support automated refunds.",
        );
      }

      if (payment.status !== "successful") {
        throw createOrderError(
          400,
          "Only successful payments can be submitted for a refund.",
        );
      }

      const order = await PharmacyOrder.findById(payment.order).session(
        session,
      );

      if (!order) {
        throw createOrderError(404, "Associated pharmacy order not found.");
      }

      if (
        String(order.patient) !== String(payment.patient) ||
        String(order.pharmacy) !== String(payment.pharmacy)
      ) {
        throw createOrderError(
          400,
          "Payment and order ownership information does not match.",
        );
      }

      if (
        order.paymentMethod !== payment.paymentMethod ||
        order.paymentStatus !== "paid"
      ) {
        throw createOrderError(
          400,
          "The order payment details are inconsistent or the order is not paid.",
        );
      }

      if (
        !Number.isSafeInteger(Number(payment.amount)) ||
        Number(payment.amount) <= 0 ||
        Number(payment.amount) !== Number(order.totalAmount) ||
        payment.currency !== order.currency
      ) {
        throw createOrderError(
          400,
          "Payment amount or currency does not match the original order.",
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
            order: order._id,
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
  let session;

  try {
    if (req.user.role !== "chemist") {
      throw createOrderError(
        403,
        "Only pharmacies can review refund requests.",
      );
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.refundId)) {
      throw createOrderError(400, "Invalid refund ID.");
    }

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      throw createOrderError(400, "Invalid review request.");
    }

    const { action, reviewNote } = req.body;

    if (!["approve", "reject"].includes(action)) {
      throw createOrderError(400, "Action must be approve or reject.");
    }

    if (
      reviewNote !== undefined &&
      (typeof reviewNote !== "string" || reviewNote.trim().length > 1000)
    ) {
      throw createOrderError(
        400,
        "Review note must be a string not exceeding 1000 characters.",
      );
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    }).lean();

    if (!pharmacy) {
      throw createOrderError(403, "A verified pharmacy profile is required.");
    }

    session = await mongoose.startSession();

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
          409,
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
    if (session) {
      await session.endSession();
    }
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
        isVerified: true,
      }).session(session);

      if (!pharmacyProfile) {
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
          409,
          "Only approved refund requests can be processed.",
        );
      }

      const payment = await PharmacyPayment.findById(refund.payment).session(
        session,
      );

      if (!payment) {
        throw createOrderError(400, "Original payment was not found.");
      }

      if (
        payment.paymentMethod !== "mpesa" ||
        payment.status !== "successful" ||
        typeof payment.mpesaReceiptNumber !== "string" ||
        !payment.mpesaReceiptNumber.trim()
      ) {
        throw createOrderError(
          400,
          "A successful M-Pesa payment with a receipt number is required.",
        );
      }

      const refundAmount = Number(refund.amount);
      const paymentAmount = Number(payment.amount);

      if (
        !Number.isSafeInteger(refundAmount) ||
        refundAmount <= 0 ||
        !Number.isSafeInteger(paymentAmount) ||
        paymentAmount <= 0 ||
        refundAmount !== paymentAmount
      ) {
        throw createOrderError(
          400,
          "Only full refunds matching the original whole-number payment amount are supported.",
        );
      }

      if (
        refund.currency !== "KES" ||
        payment.currency !== "KES" ||
        refund.currency !== payment.currency
      ) {
        throw createOrderError(
          400,
          "Refund and payment currencies must both be KES.",
        );
      }

      const order = await PharmacyOrder.findById(refund.order).session(session);

      if (!order) {
        throw createOrderError(400, "Original pharmacy order was not found.");
      }

      if (
        String(refund.patient) !== String(payment.patient) ||
        String(refund.pharmacy) !== String(payment.pharmacy) ||
        String(refund.order) !== String(payment.order) ||
        String(order.patient) !== String(payment.patient) ||
        String(order.pharmacy) !== String(payment.pharmacy)
      ) {
        throw createOrderError(
          400,
          "Refund, payment and order ownership details do not match.",
        );
      }

      if (
        order.paymentMethod !== "mpesa" ||
        order.paymentStatus !== "paid" ||
        order.currency !== "KES" ||
        Number(order.totalAmount) !== paymentAmount
      ) {
        throw createOrderError(
          400,
          "The original order payment details do not match the successful M-Pesa payment.",
        );
      }

      refund.status = "processing";
      refund.reversalRequestedAt = new Date();
      refund.reversalCallbackPayload = null;
      refund.reversalTimeoutPayload = null;
      refund.reversalResultCode = null;
      refund.reversalResultDescription = "";

      await refund.save({ session });

      reversalRequest = {
        refundId: refund._id,
        transactionId: payment.mpesaReceiptNumber.trim(),
        amount: refundAmount,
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

      return res.status(202).json({
        success: false,
        uncertain: true,
        message:
          "The reversal request could not be confirmed. The refund remains processing. Do not retry until its status has been verified.",
      });
    }

    if (
      !darajaResponse ||
      String(darajaResponse.ResponseCode) !== "0" ||
      typeof darajaResponse.OriginatorConversationID !== "string" ||
      !darajaResponse.OriginatorConversationID.trim() ||
      typeof darajaResponse.ConversationID !== "string" ||
      !darajaResponse.ConversationID.trim()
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
            darajaResponse.OriginatorConversationID.trim(),
          reversalConversationId: darajaResponse.ConversationID.trim(),
          reversalResultDescription:
            typeof darajaResponse.ResponseDescription === "string"
              ? darajaResponse.ResponseDescription
              : "",
        },
      },
      { new: true, runValidators: true },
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

export const handleMpesaReversalResult = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const result = req.body?.Result;

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw createOrderError(400, "Invalid M-Pesa reversal callback.");
    }

    const {
      OriginatorConversationID,
      ConversationID,
      ResultCode,
      ResultDesc,
      TransactionID,
    } = result;

    if (
      typeof OriginatorConversationID !== "string" ||
      !OriginatorConversationID.trim() ||
      typeof ConversationID !== "string" ||
      !ConversationID.trim() ||
      ResultCode === undefined ||
      ResultCode === null ||
      !/^-?\d+$/.test(String(ResultCode))
    ) {
      throw createOrderError(
        400,
        "Incomplete or invalid M-Pesa reversal callback.",
      );
    }

    const resultCode = Number(ResultCode);

    if (!Number.isSafeInteger(resultCode)) {
      throw createOrderError(400, "Invalid M-Pesa reversal result code.");
    }

    let callbackOutcome = "processed";

    await session.withTransaction(async () => {
      const refund = await PharmacyRefund.findOne({
        reversalOriginatorConversationId: OriginatorConversationID.trim(),
        reversalConversationId: ConversationID.trim(),
      }).session(session);

      if (!refund) {
        throw createOrderError(404, "Matching reversal request was not found.");
      }

      if (["completed", "failed"].includes(refund.status)) {
        callbackOutcome = "already_terminal";
        return;
      }

      if (refund.status !== "processing") {
        throw createOrderError(
          409,
          "Refund is not awaiting a reversal result.",
        );
      }

      refund.reversalCallbackPayload = req.body;
      refund.reversalResultCode = resultCode;
      refund.reversalResultDescription =
        typeof ResultDesc === "string" ? ResultDesc : "";

      if (resultCode !== 0) {
        refund.status = "failed";
        refund.failedAt = new Date();
        refund.failureReason =
          refund.reversalResultDescription || "M-Pesa reversal failed.";

        await refund.save({ session });
        callbackOutcome = "failed";
        return;
      }

      if (typeof TransactionID !== "string" || !TransactionID.trim()) {
        refund.reversalResultDescription =
          "Safaricom reported success but omitted the reversal transaction reference. Manual verification is required.";

        await refund.save({ session });

        callbackOutcome = "manual_review";
        return;
      }

      const payment = await PharmacyPayment.findById(refund.payment).session(
        session,
      );

      if (!payment || payment.status !== "successful") {
        throw createOrderError(
          409,
          "Original payment is not eligible for refund completion.",
        );
      }

      const refundAmount = Number(refund.amount);
      const paymentAmount = Number(payment.amount);

      if (
        !Number.isSafeInteger(refundAmount) ||
        refundAmount <= 0 ||
        !Number.isSafeInteger(paymentAmount) ||
        paymentAmount <= 0 ||
        refundAmount !== paymentAmount
      ) {
        throw createOrderError(
          409,
          "Refund amount does not match the original whole-number payment.",
        );
      }

      if (
        refund.currency !== "KES" ||
        payment.currency !== "KES" ||
        refund.currency !== payment.currency
      ) {
        throw createOrderError(
          409,
          "Refund and payment currencies do not match.",
        );
      }

      const order = await PharmacyOrder.findById(refund.order).session(session);

      if (!order || order.paymentStatus !== "paid") {
        throw createOrderError(
          409,
          "Original order payment is not eligible for refund completion.",
        );
      }

      if (
        String(refund.patient) !== String(payment.patient) ||
        String(refund.pharmacy) !== String(payment.pharmacy) ||
        String(refund.order) !== String(payment.order) ||
        String(order.patient) !== String(payment.patient) ||
        String(order.pharmacy) !== String(payment.pharmacy) ||
        order.paymentMethod !== "mpesa" ||
        order.currency !== "KES" ||
        Number(order.totalAmount) !== paymentAmount
      ) {
        throw createOrderError(
          409,
          "Refund, payment and order details do not match.",
        );
      }

      const completedAt = new Date();
      const transactionId = TransactionID.trim();

      refund.status = "completed";
      refund.refundReference = transactionId;
      refund.reversalTransactionId = transactionId;
      refund.completedAt = completedAt;

      payment.status = "refunded";
      payment.refundReference = transactionId;
      payment.refundedAt = completedAt;

      order.paymentStatus = "refunded";

      await refund.save({ session });
      await payment.save({ session });
      await order.save({ session });
    });

    if (callbackOutcome === "manual_review") {
      return res.status(200).json({
        success: true,
        manualReviewRequired: true,
        message:
          "Successful reversal callback recorded, but its transaction reference is missing. Manual verification is required.",
      });
    }

    return res.status(200).json({
      success: true,
      message:
        callbackOutcome === "already_terminal"
          ? "Reversal callback already processed."
          : callbackOutcome === "failed"
            ? "M-Pesa reversal failure recorded."
            : "M-Pesa reversal callback processed.",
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

    if (!timeout || typeof timeout !== "object" || Array.isArray(timeout)) {
      throw createOrderError(400, "Invalid M-Pesa reversal timeout callback.");
    }

    const { OriginatorConversationID, ConversationID } = timeout;

    if (
      typeof OriginatorConversationID !== "string" ||
      !OriginatorConversationID.trim() ||
      typeof ConversationID !== "string" ||
      !ConversationID.trim()
    ) {
      throw createOrderError(
        400,
        "Incomplete or invalid M-Pesa reversal timeout callback.",
      );
    }

    const refund = await PharmacyRefund.findOneAndUpdate(
      {
        reversalOriginatorConversationId: OriginatorConversationID.trim(),
        reversalConversationId: ConversationID.trim(),
        status: "processing",
      },
      {
        $set: {
          reversalTimeoutPayload: req.body,
        },
      },
      { new: true },
    );

    if (refund) {
      return res.status(200).json({
        success: true,
        message:
          "M-Pesa reversal timeout recorded. Refund remains processing pending verification.",
      });
    }

    const existingRefund = await PharmacyRefund.findOne({
      reversalOriginatorConversationId: OriginatorConversationID.trim(),
      reversalConversationId: ConversationID.trim(),
    }).select("status");

    return res.status(200).json({
      success: true,
      message: existingRefund
        ? "Refund is no longer awaiting a reversal result."
        : "No matching reversal request found.",
    });
  } catch (error) {
    console.error("M-Pesa reversal timeout callback error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to process reversal timeout callback.",
    });
  }
};
