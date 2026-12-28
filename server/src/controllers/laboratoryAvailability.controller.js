import mongoose from "mongoose";
import LaboratoryAvailability from "../models/laboratoryAvailability.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import {
  createAvailabilitySchema,
  updateAvailabilitySchema,
} from "../schemas.js";
import LaboratorySessionBooking from "../models/laboratorySessionBooking.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";

const ACTIVE_BOOKING_STATUSES = ["pending", "confirmed"];

const getVerifiedLaboratory = async (userId) => {
  return LaboratoryProfile.findOne({
    user: userId,
    isVerified: true,
  });
};

const getFutureActiveBookings = async (availabilityId) => {
  return LaboratorySessionBooking.find({
    availability: availabilityId,
    status: { $in: ACTIVE_BOOKING_STATUSES },
    appointmentDate: { $gte: new Date() },
  })
    .select("appointmentDate timeSlot startTime endTime status")
    .lean();
};

const hasScheduleStructureChanged = (current, updated) => {
  if (
    current.dayOfWeek !== updated.dayOfWeek ||
    current.availabilityType !== updated.availabilityType
  ) {
    return true;
  }

  if (current.timeSlots.length !== updated.timeSlots.length) {
    return true;
  }

  return current.timeSlots.some((currentSlot, index) => {
    const updatedSlot = updated.timeSlots[index];

    return (
      !updatedSlot ||
      currentSlot.startTime !== updatedSlot.startTime ||
      currentSlot.endTime !== updatedSlot.endTime ||
      currentSlot.capacity !== updatedSlot.capacity ||
      currentSlot.isAvailable !== updatedSlot.isAvailable
    );
  });
};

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
      timeSlots:
        updates.timeSlots ??
        availability.timeSlots.map((slot) => ({
          startTime: slot.startTime,
          endTime: slot.endTime,
          capacity: slot.capacity,
          isAvailable: slot.isAvailable,
        })),
    };

    const consistencyCheck = createAvailabilitySchema.safeParse(updatedData);

    if (!consistencyCheck.success) {
      return res.status(400).json({
        success: false,
        message: "Updated availability information is invalid.",
        errors: consistencyCheck.error.flatten(),
      });
    }

    const hasScheduleChanges = hasScheduleStructureChanged(
      availability,
      consistencyCheck.data,
    );

    if (hasScheduleChanges) {
      const futureBookings = await getFutureActiveBookings(availability._id);

      if (futureBookings.length > 0) {
        return res.status(409).json({
          success: false,
          message:
            "This schedule cannot be changed because future pending or confirmed bookings depend on it. Complete or cancel those bookings before changing the schedule.",
          affectedBookings: futureBookings.length,
        });
      }
    }

    if (updates.timeSlots) {
      availability.timeSlots = consistencyCheck.data.timeSlots;
    }

    availability.dayOfWeek = consistencyCheck.data.dayOfWeek;
    availability.availabilityType = consistencyCheck.data.availabilityType;
    availability.sessionName = consistencyCheck.data.sessionName;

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

    const futureBookings = await getFutureActiveBookings(availability._id);

    if (futureBookings.length > 0) {
      return res.status(409).json({
        success: false,
        message:
          "This availability cannot be deactivated because future pending or confirmed bookings exist. Complete or cancel those bookings first.",
        affectedBookings: futureBookings.length,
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

export const getAvailableLaboratorySessions = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can browse laboratory sessions.",
      });
    }

    const { date } = req.query;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid date in YYYY-MM-DD format.",
      });
    }

    const selectedDate = new Date(`${date}T12:00:00.000Z`);

    if (
      Number.isNaN(selectedDate.getTime()) ||
      selectedDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment date.",
      });
    }

    const days = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];

    const dayOfWeek = days[selectedDate.getUTCDay()];

    const availabilities = await LaboratoryAvailability.find({
      dayOfWeek,
      isActive: true,
    })
      .populate({
        path: "laboratory",
        match: {
          isVerified: true,
          isAcceptingOrders: true,
        },
        select: "laboratoryName phone email address",
      })
      .lean();

    const availableSessions = [];

    for (const availability of availabilities) {
      if (!availability.laboratory) {
        continue;
      }

      const tests = await LaboratoryTest.find({
        laboratory: availability.laboratory._id,
        isAvailable: true,
      })
        .select(
          "testName description category price preparationInstructions sampleType estimatedTurnaround",
        )
        .sort({ testName: 1 })
        .lean();

      const slots = [];

      for (const slot of availability.timeSlots) {
        if (!slot.isAvailable) {
          continue;
        }

        const bookedCount = await LaboratorySessionBooking.countDocuments({
          availability: availability._id,
          timeSlot: slot._id,
          status: { $in: ACTIVE_BOOKING_STATUSES },
          $expr: {
            $eq: [
              {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$appointmentDate",
                  timezone: "Africa/Nairobi",
                },
              },
              date,
            ],
          },
        });

        const remainingCapacity = Math.max(slot.capacity - bookedCount, 0);

        if (remainingCapacity === 0) {
          continue;
        }

        slots.push({
          _id: slot._id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          capacity: slot.capacity,
          bookedCount,
          remainingCapacity,
        });
      }

      if (slots.length === 0 || tests.length === 0) {
        continue;
      }

      availableSessions.push({
        availabilityId: availability._id,
        laboratory: availability.laboratory,
        date,
        dayOfWeek: availability.dayOfWeek,
        availabilityType: availability.availabilityType,
        sessionName: availability.sessionName,
        slots,
        tests,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Available laboratory sessions retrieved successfully.",
      date,
      dayOfWeek,
      total: availableSessions.length,
      sessions: availableSessions,
    });
  } catch (error) {
    console.error("Get available laboratory sessions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve available laboratory sessions.",
    });
  }
};
