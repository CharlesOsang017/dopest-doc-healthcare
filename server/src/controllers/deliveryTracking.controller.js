import mongoose from "mongoose";
import { z } from "zod";
import PharmacyOrder from "../models/pharmacyOrder.model.js";
import DeliveryLocation from "../models/deliveryLocation.model.js";

export const getMyAssignedDeliveries = async (req, res) => {
  try {
    if (req.user.role !== "courier") {
      return res.status(403).json({
        success: false,
        message: "Only couriers can view assigned deliveries.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      assignedCourier: req.user._id,
      fulfillmentMethod: "delivery",
      status: {
        $in: ["accepted", "processing", "out-for-delivery"],
      },
    };

    const skip = (page - 1) * limit;

    const [deliveries, total] = await Promise.all([
      PharmacyOrder.find(filter)
        .populate("patient", "name phone")
        .populate("pharmacy", "pharmacyName phone address")
        .populate(
          "items.medicine",
          "medicineName genericName strength dosageForm",
        )
        .sort({ courierAssignedAt: -1, createdAt: -1 })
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
      deliveries,
    });
  } catch (error) {
    console.error("Get assigned deliveries error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve assigned deliveries.",
    });
  }
};

export const updateDeliveryLocation = async (req, res) => {
  try {
    if (req.user.role !== "courier") {
      return res.status(403).json({
        success: false,
        message: "Only couriers can submit delivery locations.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const schema = z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0).optional(),
        heading: z.number().min(0).max(360).optional(),
        speed: z.number().min(0).optional(),
      })
      .strict();

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid delivery location information.",
        errors: validation.error.flatten(),
      });
    }

    const order = await PharmacyOrder.findOne({
      _id: orderId,
      assignedCourier: req.user._id,
      fulfillmentMethod: "delivery",
      status: "out-for-delivery",
    }).select("_id orderNumber patient assignedCourier status");

    if (!order) {
      return res.status(404).json({
        success: false,
        message:
          "Active delivery not found or you are not its assigned courier.",
      });
    }

    const { latitude, longitude, accuracy, heading, speed } = validation.data;

    const locationRecord = await DeliveryLocation.create({
      order: order._id,
      courier: req.user._id,
      location: {
        type: "Point",
        coordinates: [longitude, latitude],
      },
      accuracy,
      heading,
      speed,
      recordedAt: new Date(),
    });

    const payload = {
      orderId: order._id,
      orderNumber: order.orderNumber,
      courierId: req.user._id,
      location: {
        latitude,
        longitude,
      },
      accuracy: accuracy ?? null,
      heading: heading ?? null,
      speed: speed ?? null,
      recordedAt: locationRecord.recordedAt,
    };

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${order.patient}`).emit("delivery:location-updated", payload);

      io.to(`delivery:${order._id}`).emit("delivery:location-updated", payload);
    }

    return res.status(201).json({
      success: true,
      message: "Delivery location updated successfully.",
      location: payload,
    });
  } catch (error) {
    console.error("Update delivery location error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update delivery location.",
    });
  }
};

export const getDeliveryTracking = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can access their delivery tracking.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const order = await PharmacyOrder.findOne({
      _id: orderId,
      patient: req.user._id,
      fulfillmentMethod: "delivery",
    })
      .populate("pharmacy", "pharmacyName phone address")
      .populate("assignedCourier", "name phone")
      .select(
        "orderNumber status fulfillmentMethod deliveryAddress deliveryFee assignedCourier courierAssignedAt trackingNumber courierName courierTrackingNumber trackingUrl deliveredAt createdAt",
      )
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Delivery order not found.",
      });
    }

    const latestLocation = await DeliveryLocation.findOne({
      order: order._id,
    })
      .sort({ recordedAt: -1 })
      .select("location accuracy heading speed recordedAt")
      .lean();

    const location = latestLocation
      ? {
          latitude: latestLocation.location.coordinates[1],
          longitude: latestLocation.location.coordinates[0],
          accuracy: latestLocation.accuracy,
          heading: latestLocation.heading,
          speed: latestLocation.speed,
          recordedAt: latestLocation.recordedAt,
        }
      : null;

    return res.status(200).json({
      success: true,
      tracking: {
        order,
        latestLocation: location,
      },
    });
  } catch (error) {
    console.error("Get delivery tracking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve delivery tracking.",
    });
  }
};

// Retrieve paginated GPS location history for a patient's own delivery.
export const getDeliveryLocationHistory = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can access delivery location history.",
      });
    }

    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy order ID.",
      });
    }

    const order = await PharmacyOrder.findOne({
      _id: orderId,
      patient: req.user._id,
      fulfillmentMethod: "delivery",
    }).select("_id orderNumber status");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Delivery order not found.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20),
    );

    const filter = {
      order: order._id,
    };

    const skip = (page - 1) * limit;

    const [records, total] = await Promise.all([
      DeliveryLocation.find(filter)
        .sort({ recordedAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("location accuracy heading speed recordedAt")
        .lean(),

      DeliveryLocation.countDocuments(filter),
    ]);

    const locations = records.map((record) => ({
      latitude: record.location.coordinates[1],
      longitude: record.location.coordinates[0],
      accuracy: record.accuracy,
      heading: record.heading,
      speed: record.speed,
      recordedAt: record.recordedAt,
    }));

    return res.status(200).json({
      success: true,
      order: {
        id: order._id,
        orderNumber: order.orderNumber,
        status: order.status,
      },
      pagination: {
        total,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
      locations,
    });
  } catch (error) {
    console.error("Get delivery location history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve delivery location history.",
    });
  }
};
