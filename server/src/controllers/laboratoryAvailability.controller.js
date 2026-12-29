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

// Find an existing schedule with the same identifying details.
// Inactive schedules are intentionally included.
const findDuplicateAvailability = async ({
  laboratoryId,
  dayOfWeek,
  availabilityType,
  sessionName,
  excludeAvailabilityId,
}) => {
  const query = {
    laboratory: laboratoryId,
    dayOfWeek,
    availabilityType,
  };

  if (excludeAvailabilityId) {
    query._id = { $ne: excludeAvailabilityId };
  }

  if (availabilityType === "daily-sessions") {
    query.sessionName = sessionName;

    return LaboratoryAvailability.findOne(query).collation({
      locale: "en",
      strength: 2,
    });
  }

  return LaboratoryAvailability.findOne(query);
};

const getDuplicateAvailabilityMessage = (availabilityType) => {
  if (availabilityType === "fixed-slots") {
    return "A fixed-slots schedule already exists for this weekday. Update the existing schedule instead.";
  }

  return "A daily session with this name already exists for this weekday. Use a different session name.";
};

const isDuplicateAvailabilityError = (error) => {
  return error?.code === 11000;
};

const getDuplicateErrorMessage = (error, fallbackType = "fixed-slots") => {
  const availabilityType = error?.keyPattern?.sessionName
    ? "daily-sessions"
    : fallbackType;

  return getDuplicateAvailabilityMessage(availabilityType);
};

// Booking dates are stored at Nairobi midnight.
// Include today's bookings as well as future bookings.
const getFutureActiveBookings = async (availabilityId) => {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const startOfToday = new Date(`${today}T00:00:00+03:00`);

  return LaboratorySessionBooking.find({
    availability: availabilityId,
    status: { $in: ACTIVE_BOOKING_STATUSES },
    appointmentDate: { $gte: startOfToday },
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

// Preserve slot IDs whenever the same time range remains in the schedule.
// This protects references from existing and historical bookings.
const preserveExistingTimeSlotIds = (currentSlots, updatedSlots) => {
  return updatedSlots.map((updatedSlot) => {
    const matchingSlot = currentSlots.find(
      (currentSlot) =>
        currentSlot.startTime === updatedSlot.startTime &&
        currentSlot.endTime === updatedSlot.endTime,
    );

    return {
      ...(matchingSlot ? { _id: matchingSlot._id } : {}),
      startTime: updatedSlot.startTime,
      endTime: updatedSlot.endTime,
      capacity: updatedSlot.capacity,
      isAvailable: updatedSlot.isAvailable,
    };
  });
};

// CREATE LABORATORY AVAILABILITY
export const createLaboratoryAvailability = async (req, res) => {
  let attemptedAvailabilityType = "fixed-slots";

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

    attemptedAvailabilityType = validation.data.availabilityType;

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

    const duplicate = await findDuplicateAvailability({
      laboratoryId: laboratory._id,
      dayOfWeek: validation.data.dayOfWeek,
      availabilityType: validation.data.availabilityType,
      sessionName: validation.data.sessionName,
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: getDuplicateAvailabilityMessage(
          validation.data.availabilityType,
        ),
        existingAvailabilityId: duplicate._id,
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
    if (isDuplicateAvailabilityError(error)) {
      return res.status(409).json({
        success: false,
        message: getDuplicateErrorMessage(error, attemptedAvailabilityType),
      });
    }

    console.error("Create laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory availability.",
    });
  }
};

// GET MY LABORATORY AVAILABILITY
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

// UPDATE LABORATORY AVAILABILITY
export const updateLaboratoryAvailability = async (req, res) => {
  let attemptedAvailabilityType = "fixed-slots";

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

    attemptedAvailabilityType = updatedData.availabilityType;

    const consistencyCheck = createAvailabilitySchema.safeParse(updatedData);

    if (!consistencyCheck.success) {
      return res.status(400).json({
        success: false,
        message: "Updated availability information is invalid.",
        errors: consistencyCheck.error.flatten(),
      });
    }

    // Prevent changing this record into an existing schedule.
    const duplicate = await findDuplicateAvailability({
      laboratoryId: laboratory._id,
      dayOfWeek: consistencyCheck.data.dayOfWeek,
      availabilityType: consistencyCheck.data.availabilityType,
      sessionName: consistencyCheck.data.sessionName,
      excludeAvailabilityId: availability._id,
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: getDuplicateAvailabilityMessage(
          consistencyCheck.data.availabilityType,
        ),
        existingAvailabilityId: duplicate._id,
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
      availability.timeSlots = preserveExistingTimeSlotIds(
        availability.timeSlots,
        consistencyCheck.data.timeSlots,
      );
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
    if (isDuplicateAvailabilityError(error)) {
      return res.status(409).json({
        success: false,
        message: getDuplicateErrorMessage(error, attemptedAvailabilityType),
      });
    }

    console.error("Update laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update laboratory availability.",
    });
  }
};

// DEACTIVATE LABORATORY AVAILABILITY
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

// REACTIVATE LABORATORY AVAILABILITY
export const reactivateLaboratoryAvailability = async (req, res) => {
  let attemptedAvailabilityType = "fixed-slots";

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

    attemptedAvailabilityType = availability.availabilityType;

    const duplicate = await findDuplicateAvailability({
      laboratoryId: laboratory._id,
      dayOfWeek: availability.dayOfWeek,
      availabilityType: availability.availabilityType,
      sessionName: availability.sessionName,
      excludeAvailabilityId: availability._id,
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: getDuplicateAvailabilityMessage(availability.availabilityType),
        existingAvailabilityId: duplicate._id,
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
    if (isDuplicateAvailabilityError(error)) {
      return res.status(409).json({
        success: false,
        message: getDuplicateErrorMessage(error, attemptedAvailabilityType),
      });
    }

    console.error("Reactivate laboratory availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reactivate laboratory availability.",
    });
  }
};

// DELETE LABORATORY AVAILABILITY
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

// GET AVAILABLE LABORATORY SESSIONS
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
