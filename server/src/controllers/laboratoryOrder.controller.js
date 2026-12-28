import mongoose from "mongoose";
import { z } from "zod";
import LaboratoryOrder from "../models/laboratoryOder.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import { createLaboratoryOrderSchema } from "../schemas.js";
import LaboratoryResult from "../models/laboratoryResult.model.js";
import LaboratoryResultAmendment from "../models/laboratoryResultAmendment.model.js";
import LaboratoryOrderAudit from "../models/laboratoryOrderAudit.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

export const createLaboratoryOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can create laboratory orders.",
      });
    }

    const validationSchema = z.object({
      laboratoryId: z
        .string()
        .refine(
          (value) => mongoose.Types.ObjectId.isValid(value),
          "Invalid laboratory ID.",
        ),
      testIds: z
        .array(
          z
            .string()
            .refine(
              (value) => mongoose.Types.ObjectId.isValid(value),
              "Invalid laboratory test ID.",
            ),
        )
        .min(1, "At least one laboratory test is required."),
      clinicalNotes: z.string().trim().max(2000).optional(),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order information.",
        errors: validation.error.flatten(),
      });
    }

    const { laboratoryId, testIds, clinicalNotes } = validation.data;

    if (new Set(testIds).size !== testIds.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate laboratory test IDs are not allowed.",
      });
    }

    let order = null;
    let laboratoryProfile = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      laboratoryProfile = await LaboratoryProfile.findOne({
        _id: laboratoryId,
        isVerified: true,
        isAcceptingOrders: true,
      }).session(session);

      if (!laboratoryProfile) {
        failureStatus = 404;
        failureMessage =
          "Laboratory not found, not verified, or not accepting orders.";
        return;
      }

      const tests = await LaboratoryTest.find({
        _id: { $in: testIds },
        laboratory: laboratoryProfile._id,
        isAvailable: true,
      }).session(session);

      if (tests.length !== testIds.length) {
        failureStatus = 400;
        failureMessage =
          "One or more laboratory tests are unavailable or invalid.";
        return;
      }

      const testMap = new Map(tests.map((test) => [test._id.toString(), test]));

      const orderTests = testIds.map((testId) => {
        const test = testMap.get(testId);

        return {
          testName: test.testName,
          description: test.description,
          price: test.price,
        };
      });

      const totalAmount = orderTests.reduce(
        (total, test) => total + test.price,
        0,
      );

      const [createdOrder] = await LaboratoryOrder.create(
        [
          {
            patient: req.user._id,
            laboratory: laboratoryProfile._id,
            tests: orderTests,
            totalAmount,
            clinicalNotes: clinicalNotes || "",
            status: "pending",
          },
        ],
        { session },
      );

      order = createdOrder;

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "created",
            previousStatus: null,
            newStatus: "pending",
            notes: "Laboratory order created successfully.",
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    void notifyUser({
      userId: laboratoryProfile.user,
      event: "laboratory-order-created",
      subject: "New Laboratory Order - Dopest Doc Healthcare",
      message: `Hello ${laboratoryProfile.laboratoryName}, a patient has placed a new laboratory order. Please log in to your Dopest Doc Healthcare account to review and process the order.`,
      smsMessage:
        "Dopest Doc: Your laboratory has received a new patient order. Log in to your account to review and process it.",
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory order created successfully.",
      order,
    });
  } catch (error) {
    console.error("Create laboratory order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory order.",
    });
  } finally {
    await session.endSession();
  }
};

export const getMyLaboratoryOrders = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view laboratory orders.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const allowedStatuses = [
      "pending",
      "accepted",
      "rejected",
      "sample-collected",
      "processing",
      "completed",
      "cancelled",
    ];

    const filter = {
      laboratory: laboratory._id,
    };

    if (req.query.status) {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status.",
        });
      }

      filter.status = req.query.status;
    }

    const [orders, total] = await Promise.all([
      LaboratoryOrder.find(filter)
        .populate("patient", "name email phone")
        .sort({ orderedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      LaboratoryOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      orders,
    });
  } catch (error) {
    console.error("Get laboratory orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory orders.",
    });
  }
};

export const updateLaboratoryOrderStatus = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can update laboratory orders.",
      });
    }

    const { orderId } = req.params;
    const { status, laboratoryNotes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const validationSchema = z.object({
      status: z.enum(["accepted", "rejected"]),
      laboratoryNotes: z.string().trim().max(2000).optional(),
    });

    const validation = validationSchema.safeParse({
      status,
      laboratoryNotes,
    });

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order information.",
        errors: validation.error.flatten(),
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    let order = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      order = await LaboratoryOrder.findOneAndUpdate(
        {
          _id: orderId,
          laboratory: laboratory._id,
          status: "pending",
        },
        {
          $set: {
            status: validation.data.status,
            laboratoryNotes: validation.data.laboratoryNotes || "",
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!order) {
        const existingOrder = await LaboratoryOrder.exists({
          _id: orderId,
          laboratory: laboratory._id,
        }).session(session);

        failureStatus = existingOrder ? 409 : 404;

        failureMessage = existingOrder
          ? "Only pending orders can be accepted or rejected."
          : "Laboratory order not found.";

        return;
      }

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: validation.data.status,
            previousStatus: "pending",
            newStatus: validation.data.status,
            notes:
              validation.data.status === "accepted"
                ? "Laboratory accepted the order."
                : "Laboratory rejected the order.",
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    await order.populate("patient", "name email phone");

    const isAccepted = validation.data.status === "accepted";

    void notifyUser({
      userId: order.patient._id,
      event: `laboratory-order-${validation.data.status}`,
      subject: isAccepted
        ? "Laboratory Order Accepted - Dopest Doc Healthcare"
        : "Laboratory Order Rejected - Dopest Doc Healthcare",
      message: isAccepted
        ? `Hello ${order.patient.name}, your laboratory order has been accepted. Please log in to your Dopest Doc Healthcare account to view the order details and next steps.`
        : `Hello ${order.patient.name}, your laboratory order has been rejected. Please log in to your Dopest Doc Healthcare account or contact the laboratory for further information.`,
      smsMessage: isAccepted
        ? "Dopest Doc: Your laboratory order has been accepted. Log in to your account to view the details and next steps."
        : "Dopest Doc: Your laboratory order has been rejected. Please log in to your account or contact the laboratory.",
    });

    return res.status(200).json({
      success: true,
      message: `Laboratory order ${validation.data.status} successfully.`,
      order,
    });
  } catch (error) {
    console.error("Update laboratory order status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update laboratory order status.",
    });
  } finally {
    await session.endSession();
  }
};

export const updateLaboratoryOrderProgress = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can update laboratory order progress.",
      });
    }

    const { orderId } = req.params;

    const validationSchema = z.object({
      status: z.enum(["sample-collected", "processing", "completed"]),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order progress information.",
        errors: validation.error.flatten(),
      });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const nextStatus = validation.data.status;

    const allowedTransitions = {
      "sample-collected": "accepted",
      processing: "sample-collected",
      completed: "processing",
    };

    const previousStatus = allowedTransitions[nextStatus];

    const updateFields = {
      status: nextStatus,
    };

    if (nextStatus === "completed") {
      updateFields.completedAt = new Date();
    }

    let order = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      order = await LaboratoryOrder.findOneAndUpdate(
        {
          _id: orderId,
          laboratory: laboratory._id,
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

      if (!order) {
        const existingOrder = await LaboratoryOrder.exists({
          _id: orderId,
          laboratory: laboratory._id,
        }).session(session);

        failureStatus = existingOrder ? 409 : 404;

        failureMessage = existingOrder
          ? `Order must be in ${previousStatus} status before it can be moved to ${nextStatus}.`
          : "Laboratory order not found.";

        return;
      }

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: nextStatus,
            previousStatus,
            newStatus: nextStatus,
            notes: `Laboratory order progress updated from ${previousStatus} to ${nextStatus}.`,
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    await order.populate("patient", "name email phone");

    const progressMessages = {
      "sample-collected": {
        subject: "Laboratory Sample Collected - Dopest Doc Healthcare",
        message: `Hello ${order.patient.name}, your laboratory sample has been collected. Please log in to your Dopest Doc Healthcare account to follow your order.`,
        sms: "Dopest Doc: Your laboratory sample has been collected. Log in to your account to follow your order.",
      },
      processing: {
        subject: "Laboratory Tests Processing - Dopest Doc Healthcare",
        message: `Hello ${order.patient.name}, your laboratory tests are now being processed. Please log in to your Dopest Doc Healthcare account for updates.`,
        sms: "Dopest Doc: Your laboratory tests are now being processed. Log in to your account for updates.",
      },
      completed: {
        subject: "Laboratory Tests Completed - Dopest Doc Healthcare",
        message: `Hello ${order.patient.name}, your laboratory tests have been completed. Please log in to your Dopest Doc Healthcare account to check for your results.`,
        sms: "Dopest Doc: Your laboratory tests are completed. Log in to your account to check for your results.",
      },
    };

    const notification = progressMessages[nextStatus];

    void notifyUser({
      userId: order.patient._id,
      event: `laboratory-order-${nextStatus}`,
      subject: notification.subject,
      message: notification.message,
      smsMessage: notification.sms,
    });

    return res.status(200).json({
      success: true,
      message: "Laboratory order progress updated successfully.",
      order,
    });
  } catch (error) {
    console.error("Update laboratory order progress error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update laboratory order progress.",
    });
  } finally {
    await session.endSession();
  }
};

export const getMyPatientLaboratoryOrders = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their laboratory orders.",
      });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const allowedStatuses = [
      "pending",
      "accepted",
      "rejected",
      "sample-collected",
      "processing",
      "completed",
      "cancelled",
    ];

    const filter = {
      patient: req.user._id,
    };

    if (req.query.status) {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status.",
        });
      }

      filter.status = req.query.status;
    }

    const [orders, total] = await Promise.all([
      LaboratoryOrder.find(filter)
        .populate({
          path: "laboratory",
          select: "laboratoryName phone email address",
        })
        .sort({ orderedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      LaboratoryOrder.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      orders,
    });
  } catch (error) {
    console.error("Get patient laboratory orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory orders.",
    });
  }
};

export const cancelLaboratoryOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel laboratory orders.",
      });
    }

    const { orderId } = req.params;

    const validationSchema = z.object({
      cancellationReason: z
        .string()
        .trim()
        .min(1, "Cancellation reason is required.")
        .max(500, "Cancellation reason cannot exceed 500 characters."),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order cancellation information.",
        errors: validation.error.flatten(),
      });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    let order = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      const existingOrder = await LaboratoryOrder.findOne({
        _id: orderId,
        patient: req.user._id,
      }).session(session);

      if (!existingOrder) {
        failureStatus = 404;
        failureMessage = "Laboratory order not found.";
        return;
      }

      if (!["pending", "accepted"].includes(existingOrder.status)) {
        failureStatus = 409;
        failureMessage = "Only pending or accepted orders can be cancelled.";
        return;
      }

      const previousStatus = existingOrder.status;

      order = await LaboratoryOrder.findOneAndUpdate(
        {
          _id: orderId,
          patient: req.user._id,
          status: previousStatus,
        },
        {
          $set: {
            status: "cancelled",
            cancelledAt: new Date(),
            cancellationReason: validation.data.cancellationReason,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!order) {
        failureStatus = 409;
        failureMessage =
          "The laboratory order has already been updated. Please refresh and try again.";
        return;
      }

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "cancelled",
            previousStatus,
            newStatus: "cancelled",
            notes: validation.data.cancellationReason,
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    // Load laboratory information for its cancellation notification.
    const laboratory = await LaboratoryProfile.findById(
      order.laboratory,
    ).select("user laboratoryName");

    // Notify the laboratory about the patient cancellation.
    if (laboratory?.user) {
      void notifyUser({
        userId: laboratory.user,
        event: "laboratory-order-cancelled",
        subject: "Laboratory Order Cancelled - Dopest Doc Healthcare",
        message: `Hello ${laboratory.laboratoryName}, a patient has cancelled a laboratory order. Please log in to your Dopest Doc Healthcare account to review the update.`,
        smsMessage:
          "Dopest Doc: A patient has cancelled a laboratory order. Log in to your laboratory account to review the update.",
      });
    } else {
      console.error(
        "Laboratory cancellation notification skipped: laboratory user reference missing.",
        { orderId: order._id },
      );
    }

    // Confirm cancellation to the patient.
    void notifyUser({
      userId: order.patient,
      event: "laboratory-order-cancellation-confirmed",
      subject:
        "Laboratory Order Cancellation Confirmed - Dopest Doc Healthcare",
      message: `Your laboratory order has been successfully cancelled. Reason: ${validation.data.cancellationReason}. Log in to your Dopest Doc Healthcare account to review your order history.`,
      smsMessage: `Dopest Doc: Your laboratory order has been cancelled successfully. Reason: ${validation.data.cancellationReason}.`,
    });

    return res.status(200).json({
      success: true,
      message: "Laboratory order cancelled successfully.",
      order,
    });
  } catch (error) {
    console.error("Cancel laboratory order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel laboratory order.",
    });
  } finally {
    await session.endSession();
  }
};

export const getLaboratoryOrderStatistics = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view order statistics.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const statistics = await LaboratoryOrder.aggregate([
      {
        $match: {
          laboratory: laboratory._id,
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          accepted: {
            $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] },
          },
          sampleCollected: {
            $sum: {
              $cond: [{ $eq: ["$status", "sample-collected"] }, 1, 0],
            },
          },
          processing: {
            $sum: { $cond: [{ $eq: ["$status", "processing"] }, 1, 0] },
          },
          completed: {
            $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
          },
          rejected: {
            $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
          },
          cancelled: {
            $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] },
          },
        },
      },
      {
        $project: {
          _id: 0,
          total: 1,
          pending: 1,
          accepted: 1,
          sampleCollected: 1,
          processing: 1,
          completed: 1,
          rejected: 1,
          cancelled: 1,
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      statistics: statistics[0] || {
        total: 0,
        pending: 0,
        accepted: 0,
        sampleCollected: 0,
        processing: 0,
        completed: 0,
        rejected: 0,
        cancelled: 0,
      },
    });
  } catch (error) {
    console.error("Get laboratory order statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory order statistics.",
    });
  }
};

export const getMyPatientLaboratoryResults = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their laboratory results.",
      });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const [results, total] = await Promise.all([
      LaboratoryResult.find({
        patient: req.user._id,
      })
        .populate("laboratory", "laboratoryName phone email address")
        .populate("order", "tests totalAmount orderedAt status")
        .populate("releasedBy", "name")
        .sort({ releasedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      LaboratoryResult.countDocuments({
        patient: req.user._id,
      }),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      results,
    });
  } catch (error) {
    console.error("Get patient laboratory results error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory results.",
    });
  }
};

export const createLaboratoryResult = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can submit test results.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const resultItemSchema = z.object({
      testName: z.string().trim().min(1).max(200),
      resultValue: z.string().trim().min(1).max(500),
      unit: z.string().trim().max(100).optional(),
      referenceRange: z.string().trim().max(200).optional(),
      interpretation: z.enum([
        "normal",
        "abnormal",
        "critical",
        "inconclusive",
      ]),
      comments: z.string().trim().max(1000).optional(),
    });

    const validationSchema = z.object({
      results: z.array(resultItemSchema).min(1).max(30),
      overallNotes: z.string().trim().max(2000).optional(),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory result information.",
        errors: validation.error.flatten(),
      });
    }

    let result = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      const laboratory = await LaboratoryProfile.findOne({
        user: req.user._id,
        isVerified: true,
      }).session(session);

      if (!laboratory) {
        failureStatus = 404;
        failureMessage = "Verified laboratory profile not found.";
        return;
      }

      const order = await LaboratoryOrder.findOne({
        _id: orderId,
        laboratory: laboratory._id,
      }).session(session);

      if (!order) {
        failureStatus = 404;
        failureMessage = "Laboratory order not found.";
        return;
      }

      if (order.status !== "completed") {
        failureStatus = 409;
        failureMessage = "Results can only be submitted for completed orders.";
        return;
      }

      const orderedTestNames = order.tests.map((test) =>
        test.testName.trim().toLowerCase(),
      );

      const submittedTestNames = validation.data.results.map((result) =>
        result.testName.trim().toLowerCase(),
      );

      if (
        new Set(submittedTestNames).size !== submittedTestNames.length ||
        submittedTestNames.length !== orderedTestNames.length ||
        submittedTestNames.some(
          (testName) => !orderedTestNames.includes(testName),
        )
      ) {
        failureStatus = 400;
        failureMessage =
          "Submitted results must contain each ordered test exactly once.";
        return;
      }

      const existingResult = await LaboratoryResult.exists({
        order: order._id,
      }).session(session);

      if (existingResult) {
        failureStatus = 409;
        failureMessage = "Results have already been submitted for this order.";
        return;
      }

      const [createdResult] = await LaboratoryResult.create(
        [
          {
            order: order._id,
            patient: order.patient,
            laboratory: laboratory._id,
            results: validation.data.results,
            overallNotes: validation.data.overallNotes || "",
            releasedBy: req.user._id,
          },
        ],
        { session },
      );

      result = createdResult;

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "result-submitted",
            previousStatus: "completed",
            newStatus: "completed",
            notes: "Laboratory results submitted successfully.",
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    void notifyUser({
      userId: result.patient,
      event: "laboratory-result-submitted",
      subject: "Laboratory Results Available - Dopest Doc Healthcare",
      message:
        "Your laboratory results are now available. Please log in to your secure Dopest Doc Healthcare account to review them.",
      smsMessage:
        "Dopest Doc: Your laboratory results are now available. Log in to your secure account to review them.",
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory results submitted successfully.",
      result,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Results have already been submitted for this order.",
      });
    }

    console.error("Create laboratory result error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit laboratory results.",
    });
  } finally {
    await session.endSession();
  }
};

export const getMyLaboratoryResults = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view their submitted results.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const filter = {
      laboratory: laboratory._id,
    };

    if (req.query.orderId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.orderId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid laboratory order ID.",
        });
      }

      filter.order = req.query.orderId;
    }

    const [results, total] = await Promise.all([
      LaboratoryResult.find(filter)
        .populate("patient", "name email phone")
        .populate("order", "tests totalAmount orderedAt status")
        .populate("releasedBy", "name")
        .sort({ releasedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      LaboratoryResult.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      results,
    });
  } catch (error) {
    console.error("Get laboratory results error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory results.",
    });
  }
};

export const createLaboratoryResultAmendment = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can amend laboratory results.",
      });
    }

    const { resultId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(resultId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory result ID.",
      });
    }

    const amendmentItemSchema = z.object({
      testName: z.string().trim().min(1).max(200),
      correctedValue: z.string().trim().min(1).max(500),
      correctedInterpretation: z
        .enum(["normal", "abnormal", "critical", "inconclusive"])
        .optional(),
      reason: z.string().trim().min(1).max(1000),
    });

    const validationSchema = z.object({
      amendments: z.array(amendmentItemSchema).min(1).max(30),
      overallReason: z.string().trim().min(1).max(2000),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory result amendment information.",
        errors: validation.error.flatten(),
      });
    }

    let amendment = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      const laboratory = await LaboratoryProfile.findOne({
        user: req.user._id,
        isVerified: true,
      }).session(session);

      if (!laboratory) {
        failureStatus = 404;
        failureMessage = "Verified laboratory profile not found.";
        return;
      }

      const originalResult = await LaboratoryResult.findOne({
        _id: resultId,
        laboratory: laboratory._id,
      }).session(session);

      if (!originalResult) {
        failureStatus = 404;
        failureMessage = "Laboratory result not found.";
        return;
      }

      const submittedNames = validation.data.amendments.map((item) =>
        item.testName.trim().toLowerCase(),
      );

      if (new Set(submittedNames).size !== submittedNames.length) {
        failureStatus = 400;
        failureMessage = "Duplicate test names are not allowed.";
        return;
      }

      const amendmentItems = [];

      for (const item of validation.data.amendments) {
        const originalItem = originalResult.results.find(
          (result) =>
            result.testName.trim().toLowerCase() ===
            item.testName.trim().toLowerCase(),
        );

        if (!originalItem) {
          failureStatus = 400;
          failureMessage = `Test "${item.testName}" does not exist in the original result.`;
          return;
        }

        amendmentItems.push({
          testName: originalItem.testName,
          previousValue: originalItem.resultValue,
          correctedValue: item.correctedValue,
          previousInterpretation: originalItem.interpretation,
          correctedInterpretation:
            item.correctedInterpretation ?? originalItem.interpretation,
          reason: item.reason,
        });
      }

      const [createdAmendment] = await LaboratoryResultAmendment.create(
        [
          {
            laboratoryResult: originalResult._id,
            order: originalResult.order,
            patient: originalResult.patient,
            laboratory: laboratory._id,
            amendments: amendmentItems,
            overallReason: validation.data.overallReason,
            amendedBy: req.user._id,
          },
        ],
        { session },
      );

      amendment = createdAmendment;

      const order = await LaboratoryOrder.findOne({
        _id: originalResult.order,
        laboratory: laboratory._id,
      }).session(session);

      if (!order) {
        throw new Error("Associated laboratory order could not be found.");
      }

      await LaboratoryOrderAudit.create(
        [
          {
            order: order._id,
            performedBy: req.user._id,
            action: "result-amended",
            previousStatus: "completed",
            newStatus: "completed",
            notes: validation.data.overallReason,
          },
        ],
        { session },
      );
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    void notifyUser({
      userId: amendment.patient,
      event: "laboratory-result-amended",
      subject: "Laboratory Results Updated - Dopest Doc Healthcare",
      message:
        "Your laboratory results have been updated by the issuing laboratory. Please log in to your secure Dopest Doc Healthcare account to review the amended results.",
      smsMessage:
        "Dopest Doc: Your laboratory results have been updated. Log in to your secure account to review the amended results.",
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory result amended successfully.",
      amendment,
    });
  } catch (error) {
    console.error("Create laboratory result amendment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to amend laboratory results.",
    });
  } finally {
    await session.endSession();
  }
};

export const getLaboratoryResultAmendments = async (req, res) => {
  try {
    const { resultId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(resultId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory result ID.",
      });
    }

    const result = await LaboratoryResult.findById(resultId).lean();

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Laboratory result not found.",
      });
    }

    if (req.user.role === "patient") {
      if (result.patient.toString() !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view these amendments.",
        });
      }
    } else if (req.user.role === "laboratory") {
      const laboratoryProfile = await LaboratoryProfile.findOne({
        user: req.user._id,
      }).select("_id");

      if (
        !laboratoryProfile ||
        result.laboratory.toString() !== laboratoryProfile._id.toString()
      ) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view these amendments.",
        });
      }
    } else {
      return res.status(403).json({
        success: false,
        message: "Only the patient or issuing laboratory can view amendments.",
      });
    }

    const amendments = await LaboratoryResultAmendment.find({
      laboratoryResult: resultId,
    })
      .populate("amendedBy", "name")
      .sort({ createdAt: 1 })
      .lean();

    const effectiveResults = result.results.map((originalItem) => {
      let currentItem = { ...originalItem };

      for (const amendment of amendments) {
        const correction = amendment.amendments.find(
          (item) =>
            item.testName.toLowerCase() === originalItem.testName.toLowerCase(),
        );

        if (correction) {
          currentItem.resultValue = correction.correctedValue;
          currentItem.interpretation = correction.correctedInterpretation;
        }
      }

      return currentItem;
    });

    return res.status(200).json({
      success: true,
      originalResult: {
        _id: result._id,
        results: result.results,
        overallNotes: result.overallNotes,
        releasedAt: result.releasedAt,
      },
      effectiveResults,
      totalAmendments: amendments.length,
      amendments,
    });
  } catch (error) {
    console.error("Get laboratory result amendments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory result amendments.",
    });
  }
};

export const getLaboratoryAmendmentStatistics = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view amendment statistics.",
      });
    }

    const laboratoryProfile = await LaboratoryProfile.findOne({
      user: req.user._id,
    }).select("_id");

    if (!laboratoryProfile) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const statistics = await LaboratoryResultAmendment.aggregate([
      {
        $match: {
          laboratory: laboratoryProfile._id,
        },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                totalAmendments: { $sum: 1 },
                totalCorrectedItems: {
                  $sum: { $size: "$amendments" },
                },
              },
            },
            {
              $project: {
                _id: 0,
                totalAmendments: 1,
                totalCorrectedItems: 1,
              },
            },
          ],
          recentAmendments: [
            { $sort: { createdAt: -1 } },
            { $limit: 5 },
            {
              $project: {
                laboratoryResult: 1,
                amendments: 1,
                overallReason: 1,
                createdAt: 1,
              },
            },
          ],
        },
      },
    ]);

    const summary = statistics[0]?.summary[0] || {
      totalAmendments: 0,
      totalCorrectedItems: 0,
    };

    return res.status(200).json({
      success: true,
      statistics: {
        ...summary,
        recentAmendments: statistics[0]?.recentAmendments || [],
      },
    });
  } catch (error) {
    console.error("Laboratory amendment statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve amendment statistics.",
    });
  }
};

export const getLaboratoryOrderById = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const order = await LaboratoryOrder.findById(orderId)
      .populate("patient", "name email phone")
      .populate({
        path: "laboratory",
        select: "laboratoryName registrationNumber phone email address",
        populate: {
          path: "user",
          select: "name email phone",
        },
      })
      .populate("doctor", "name")
      .populate("appointment", "appointmentDate startTime endTime status")
      .populate("medicalRecord", "title recordType recordedAt")
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Laboratory order not found.",
      });
    }

    if (req.user.role === "patient") {
      if (order.patient._id.toString() !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this order.",
        });
      }
    } else if (req.user.role === "laboratory") {
      const laboratoryProfile = await LaboratoryProfile.findOne({
        user: req.user._id,
      }).select("_id");

      if (
        !laboratoryProfile ||
        order.laboratory._id.toString() !== laboratoryProfile._id.toString()
      ) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this order.",
        });
      }
    } else {
      return res.status(403).json({
        success: false,
        message: "Only the patient or issuing laboratory can view this order.",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get laboratory order details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory order details.",
    });
  }
};

export const getLaboratoryOrderAuditHistory = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const skip = (page - 1) * limit;

    let orderFilter = { _id: orderId };

    if (req.user.role === "patient") {
      orderFilter.patient = req.user._id;
    } else if (req.user.role === "laboratory") {
      const laboratory = await LaboratoryProfile.findOne({
        user: req.user._id,
      });

      if (!laboratory) {
        return res.status(404).json({
          success: false,
          message: "Laboratory profile not found.",
        });
      }

      orderFilter.laboratory = laboratory._id;
    } else {
      return res.status(403).json({
        success: false,
        message:
          "You are not authorized to view laboratory order audit history.",
      });
    }

    const orderExists = await LaboratoryOrder.exists(orderFilter);

    if (!orderExists) {
      return res.status(404).json({
        success: false,
        message: "Laboratory order not found.",
      });
    }

    const [auditHistory, total] = await Promise.all([
      LaboratoryOrderAudit.find({
        order: orderId,
      })
        .populate("performedBy", "name role")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      LaboratoryOrderAudit.countDocuments({
        order: orderId,
      }),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      auditHistory,
    });
  } catch (error) {
    console.error("Get laboratory order audit history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory order audit history.",
    });
  }
};

export const getLaboratoryOrderAuditStatistics = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view audit statistics.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const orderIds = await LaboratoryOrder.distinct("_id", {
      laboratory: laboratory._id,
    });

    const [actionStatistics, recentActivity] = await Promise.all([
      LaboratoryOrderAudit.aggregate([
        {
          $match: {
            order: { $in: orderIds },
          },
        },
        {
          $group: {
            _id: "$action",
            count: { $sum: 1 },
          },
        },
      ]),

      LaboratoryOrderAudit.find({
        order: { $in: orderIds },
      })
        .populate("performedBy", "name role")
        .populate("order", "status totalAmount orderedAt")
        .sort({ createdAt: -1, _id: -1 })
        .limit(5)
        .lean(),
    ]);

    const statistics = {
      totalEvents: 0,
      created: 0,
      accepted: 0,
      rejected: 0,
      sampleCollected: 0,
      processing: 0,
      completed: 0,
      cancelled: 0,
    };

    const actionFieldMap = {
      created: "created",
      accepted: "accepted",
      rejected: "rejected",
      "sample-collected": "sampleCollected",
      processing: "processing",
      completed: "completed",
      cancelled: "cancelled",
    };

    for (const item of actionStatistics) {
      const field = actionFieldMap[item._id];

      if (field) {
        statistics[field] = item.count;
        statistics.totalEvents += item.count;
      }
    }

    return res.status(200).json({
      success: true,
      statistics,
      recentActivity,
    });
  } catch (error) {
    console.error("Get laboratory order audit statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory order audit statistics.",
    });
  }
};
