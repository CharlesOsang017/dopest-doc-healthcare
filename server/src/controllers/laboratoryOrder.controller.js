import mongoose from "mongoose";
import { z } from "zod";
import LaboratoryOrder from "../models/laboratoryOder.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import { createLaboratoryOrderSchema } from "../schemas.js";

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
