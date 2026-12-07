import mongoose from "mongoose";
import LaboratoryAvailability from "../models/laboratoryAvailability.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import {
  createAvailabilitySchema,
  updateAvailabilitySchema,
} from "../schemas.js";
import LaboratorySessionBooking from "../models/laboratorySessionBooking.model.js";

const getVerifiedLaboratory = async (userId) => {
  return LaboratoryProfile.findOne({
    user: userId,
    isVerified: true,
  });
};

// Create laboratory availability
export const createLaboratoryAvailability = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratory accounts can manage availability.",
      });
    }

    const validation = createAvailabilitySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory availability information.",
        errors: validation.error.flatten(),
      });
    }

    const laboratory = await getVerifiedLaboratory(req.user._id);

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    if (!laboratory.isAcceptingOrders) {
      return res.status(403).json({
        success: false,
        message: "Your laboratory is not currently accepting bookings.",
      });
    }

    const availability = await LaboratoryAvailability.create({
      ...validation.data,
      laboratory: laboratory._id,
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory availability created successfully.",
      availability,
    });
  } catch (error) {
    console.error("Create laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory availability.",
    });
  }
};

// Get own laboratory availability
export const getMyLaboratoryAvailability = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratory accounts can view their availability.",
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

    const availability = await LaboratoryAvailability.find({
      laboratory: laboratory._id,
    })
      .sort({ dayOfWeek: 1, availabilityType: 1, sessionName: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      total: availability.length,
      availability,
    });
  } catch (error) {
    console.error("Get laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory availability.",
    });
  }
};

export const updateLaboratoryAvailability = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratory accounts can manage availability.",
      });
    }

    const { availabilityId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(availabilityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability ID.",
      });
    }

    const validation = updateAvailabilitySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory availability information.",
        errors: validation.error.flatten(),
      });
    }

    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const laboratory = await getVerifiedLaboratory(req.user._id);

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const availability = await LaboratoryAvailability.findOne({
      _id: availabilityId,
      laboratory: laboratory._id,
    });

    if (!availability) {
      return res.status(404).json({
        success: false,
        message: "Laboratory availability not found.",
      });
    }

    const updates = validation.data;

    const updatedData = {
      dayOfWeek: updates.dayOfWeek ?? availability.dayOfWeek,
      availabilityType:
        updates.availabilityType ?? availability.availabilityType,
      sessionName: updates.sessionName ?? availability.sessionName,
      timeSlots: updates.timeSlots ?? availability.timeSlots,
    };

    const consistencyCheck = createAvailabilitySchema.safeParse(updatedData);

    if (!consistencyCheck.success) {
      return res.status(400).json({
        success: false,
        message: "Updated availability information is invalid.",
        errors: consistencyCheck.error.flatten(),
      });
    }

    Object.assign(availability, consistencyCheck.data);

    await availability.save();

    return res.status(200).json({
      success: true,
      message: "Laboratory availability updated successfully.",
      availability,
    });
  } catch (error) {
    console.error("Update laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update laboratory availability.",
    });
  }
};

export const deactivateLaboratoryAvailability = async (req, res) => {
  try {
    const { availabilityId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(availabilityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability ID.",
      });
    }

    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can deactivate availability.",
      });
    }

    const laboratory = await getVerifiedLaboratory(req.user._id);

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const availability = await LaboratoryAvailability.findOne({
      _id: availabilityId,
      laboratory: laboratory._id,
    });

    if (!availability) {
      return res.status(404).json({
        success: false,
        message: "Laboratory availability not found.",
      });
    }

    availability.isActive = false;
    await availability.save();

    return res.status(200).json({
      success: true,
      message: "Laboratory availability deactivated successfully.",
      availability,
    });
  } catch (error) {
    console.error("Deactivate laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to deactivate laboratory availability.",
    });
  }
};

export const reactivateLaboratoryAvailability = async (req, res) => {
  try {
    const { availabilityId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(availabilityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability ID.",
      });
    }

    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can reactivate availability.",
      });
    }

    const laboratory = await getVerifiedLaboratory(req.user._id);

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    if (!laboratory.isAcceptingOrders) {
      return res.status(403).json({
        success: false,
        message: "Your laboratory is currently not accepting orders.",
      });
    }

    const availability = await LaboratoryAvailability.findOne({
      _id: availabilityId,
      laboratory: laboratory._id,
    });

    if (!availability) {
      return res.status(404).json({
        success: false,
        message: "Laboratory availability not found.",
      });
    }

    availability.isActive = true;
    await availability.save();

    return res.status(200).json({
      success: true,
      message: "Laboratory availability reactivated successfully.",
      availability,
    });
  } catch (error) {
    console.error("Reactivate laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reactivate laboratory availability.",
    });
  }
};

export const deleteLaboratoryAvailability = async (req, res) => {
  try {
    const { availabilityId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(availabilityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability ID.",
      });
    }

    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can delete availability.",
      });
    }

    const laboratory = await getVerifiedLaboratory(req.user._id);

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const availability = await LaboratoryAvailability.findOne({
      _id: availabilityId,
      laboratory: laboratory._id,
    });

    if (!availability) {
      return res.status(404).json({
        success: false,
        message: "Laboratory availability not found.",
      });
    }

    const existingBookings = await LaboratorySessionBooking.exists({
      availability: availability._id,
    });

    if (existingBookings) {
      return res.status(409).json({
        success: false,
        message:
          "This availability cannot be deleted because it has associated bookings. Deactivate it instead.",
      });
    }

    await LaboratoryAvailability.findByIdAndDelete(availability._id);

    return res.status(200).json({
      success: true,
      message: "Laboratory availability deleted successfully.",
    });
  } catch (error) {
    console.error("Delete laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete laboratory availability.",
    });
  }
};
