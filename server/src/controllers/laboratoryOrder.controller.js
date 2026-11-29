import mongoose from "mongoose";
import { z } from "zod";
import LaboratoryOrder from "../models/laboratoryOder.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import { createLaboratoryOrderSchema } from "../schemas.js";
import LaboratoryResult from "../models/laboratoryResult.model.js";
import LaboratoryResultAmendment from "../models/laboratoryResultAmendment.model.js";

export const createLaboratoryOrder = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can create laboratory orders.",
      });
    }

    const validation = createLaboratoryOrderSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order information.",
        errors: validation.error.flatten(),
      });
    }

    const { laboratoryId, testIds, clinicalNotes } = validation.data;

    const laboratory = await LaboratoryProfile.findOne({
      _id: laboratoryId,
      isVerified: true,
      isAcceptingOrders: true,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory not found or not accepting orders.",
      });
    }

    const selectedTests = await LaboratoryTest.find({
      _id: { $in: testIds },
      laboratory: laboratory._id,
      isAvailable: true,
    }).lean();

    if (selectedTests.length !== testIds.length) {
      return res.status(400).json({
        success: false,
        message:
          "One or more selected tests are unavailable or do not belong to this laboratory.",
      });
    }

    const orderTests = selectedTests.map((test) => ({
      testName: test.testName,
      description: test.description,
      price: test.price,
    }));

    const totalAmount = orderTests.reduce(
      (total, test) => total + test.price,
      0,
    );

    const order = await LaboratoryOrder.create({
      patient: req.user._id,
      laboratory: laboratory._id,
      tests: orderTests,
      totalAmount,
      clinicalNotes: clinicalNotes || "",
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

    const order = await LaboratoryOrder.findOneAndUpdate(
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
      },
    ).populate("patient", "name email phone");

    if (!order) {
      const existingOrder = await LaboratoryOrder.exists({
        _id: orderId,
        laboratory: laboratory._id,
      });

      if (!existingOrder) {
        return res.status(404).json({
          success: false,
          message: "Laboratory order not found.",
        });
      }

      return res.status(409).json({
        success: false,
        message: "Only pending orders can be accepted or rejected.",
      });
    }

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
  }
};

export const updateLaboratoryOrderProgress = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can update order progress.",
      });
    }

    const { orderId } = req.params;

    const validationSchema = z.object({
      status: z.enum(["sample-collected", "processing", "completed"]),
      laboratoryNotes: z.string().trim().max(2000).optional(),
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

    const allowedTransitions = {
      accepted: "sample-collected",
      "sample-collected": "processing",
      processing: "completed",
    };

    const currentOrder = await LaboratoryOrder.findOne({
      _id: orderId,
      laboratory: laboratory._id,
    }).select("status");

    if (!currentOrder) {
      return res.status(404).json({
        success: false,
        message: "Laboratory order not found.",
      });
    }

    const requestedStatus = validation.data.status;

    if (allowedTransitions[currentOrder.status] !== requestedStatus) {
      return res.status(409).json({
        success: false,
        message: `Cannot move order from ${currentOrder.status} to ${requestedStatus}.`,
      });
    }

    const update = {
      status: requestedStatus,
      laboratoryNotes: validation.data.laboratoryNotes || "",
    };

    if (requestedStatus === "completed") {
      update.completedAt = new Date();
    }

    const order = await LaboratoryOrder.findOneAndUpdate(
      {
        _id: orderId,
        laboratory: laboratory._id,
        status: currentOrder.status,
      },
      { $set: update },
      {
        new: true,
        runValidators: true,
      },
    ).populate("patient", "name email phone");

    if (!order) {
      return res.status(409).json({
        success: false,
        message: "The order status changed. Please refresh and try again.",
      });
    }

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
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel laboratory orders.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order ID.",
      });
    }

    const validationSchema = z.object({
      cancellationReason: z.string().trim().min(3).max(500),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "A valid cancellation reason is required.",
        errors: validation.error.flatten(),
      });
    }

    const order = await LaboratoryOrder.findOneAndUpdate(
      {
        _id: orderId,
        patient: req.user._id,
        status: { $in: ["pending", "accepted"] },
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
      },
    ).populate("laboratory", "laboratoryName phone email");

    if (!order) {
      const existingOrder = await LaboratoryOrder.exists({
        _id: orderId,
        patient: req.user._id,
      });

      if (!existingOrder) {
        return res.status(404).json({
          success: false,
          message: "Laboratory order not found.",
        });
      }

      return res.status(409).json({
        success: false,
        message: "This laboratory order can no longer be cancelled.",
      });
    }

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

export const createLaboratoryResult = async (req, res) => {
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

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Verified laboratory profile not found.",
      });
    }

    const order = await LaboratoryOrder.findOne({
      _id: orderId,
      laboratory: laboratory._id,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Laboratory order not found.",
      });
    }

    if (order.status !== "completed") {
      return res.status(409).json({
        success: false,
        message: "Results can only be submitted for completed orders.",
      });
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
      return res.status(400).json({
        success: false,
        message:
          "Submitted results must contain each ordered test exactly once.",
      });
    }

    const existingResult = await LaboratoryResult.exists({
      order: order._id,
    });

    if (existingResult) {
      return res.status(409).json({
        success: false,
        message: "Results have already been submitted for this order.",
      });
    }

    const result = await LaboratoryResult.create({
      order: order._id,
      patient: order.patient,
      laboratory: laboratory._id,
      results: validation.data.results,
      overallNotes: validation.data.overallNotes || "",
      releasedBy: req.user._id,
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

    const interpretationSchema = z.enum([
      "normal",
      "abnormal",
      "critical",
      "inconclusive",
    ]);

    const validationSchema = z.object({
      amendments: z
        .array(
          z.object({
            testName: z.string().trim().min(1).max(200),
            correctedValue: z.string().trim().min(1).max(500),
            correctedInterpretation: interpretationSchema,
            reason: z.string().trim().min(3).max(1000),
          }),
        )
        .min(1)
        .max(30),
      overallReason: z.string().trim().min(3).max(2000),
    });

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory result amendment information.",
        errors: validation.error.flatten(),
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Verified laboratory profile not found.",
      });
    }

    const result = await LaboratoryResult.findOne({
      _id: resultId,
      laboratory: laboratory._id,
    });

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Laboratory result not found.",
      });
    }

    const submittedNames = validation.data.amendments.map((item) =>
      item.testName.toLowerCase(),
    );

    if (new Set(submittedNames).size !== submittedNames.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate test amendments are not allowed.",
      });
    }

    const amendmentEntries = [];

    for (const amendment of validation.data.amendments) {
      const existingResult = result.results.find(
        (item) =>
          item.testName.toLowerCase() === amendment.testName.toLowerCase(),
      );

      if (!existingResult) {
        return res.status(400).json({
          success: false,
          message: `Test "${amendment.testName}" was not found in the original results.`,
        });
      }

      amendmentEntries.push({
        testName: existingResult.testName,
        previousValue: existingResult.resultValue,
        correctedValue: amendment.correctedValue,
        previousInterpretation: existingResult.interpretation,
        correctedInterpretation: amendment.correctedInterpretation,
        reason: amendment.reason,
      });
    }

    const amendmentRecord = await LaboratoryResultAmendment.create({
      laboratoryResult: result._id,
      laboratory: laboratory._id,
      amendedBy: req.user._id,
      amendments: amendmentEntries,
      overallReason: validation.data.overallReason,
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory result amendment recorded successfully.",
      amendment: amendmentRecord,
    });
  } catch (error) {
    console.error("Create laboratory result amendment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to record laboratory result amendment.",
    });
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
