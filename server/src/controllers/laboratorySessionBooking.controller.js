import mongoose from "mongoose";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryAvailability from "../models/laboratoryAvailability.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import LaboratorySessionBooking from "../models/laboratorySessionBooking.model.js";
import User from "../models/user.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";
import LaboratorySessionCapacity from "../models/laboratorySessionCapacity.model.js";

const sendBookingNotification = async (payload) => {
  try {
    await notifyUser(payload);
  } catch (error) {
    console.error("Laboratory session booking notification failed:", {
      event: payload.event,
      userId: payload.userId,
      message: error.message,
    });
  }
};

const updateBookingAndReleaseCapacity = async ({ filter, update, session }) => {
  const booking = await LaboratorySessionBooking.findOneAndUpdate(
    filter,
    update,
    {
      new: true,
      session,
    },
  );

  if (!booking) {
    return null;
  }

  const capacityResult = await LaboratorySessionCapacity.updateOne(
    {
      availability: booking.availability,
      timeSlot: booking.timeSlot,
      appointmentDate: booking.appointmentDate,
      bookedCount: { $gt: 0 },
    },
    {
      $inc: { bookedCount: -1 },
    },
    { session },
  );

  if (capacityResult.modifiedCount !== 1) {
    throw new Error(
      "Laboratory session capacity could not be released. Transaction aborted.",
    );
  }

  return booking;
};

export const createLaboratorySessionBooking = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can book laboratory sessions.",
      });
    }

    const {
      laboratoryId,
      testId,
      availabilityId,
      timeSlotId,
      appointmentDate,
      patientNotes,
      doctorRecommendation,
    } = req.body;

    if (
      !laboratoryId ||
      !testId ||
      !availabilityId ||
      !timeSlotId ||
      !appointmentDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required booking details.",
      });
    }

    const ids = [laboratoryId, testId, availabilityId, timeSlotId];

    if (!ids.every((id) => mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({
        success: false,
        message: "One or more provided IDs are invalid.",
      });
    }

    let doctor = null;

    if (doctorRecommendation) {
      if (!mongoose.Types.ObjectId.isValid(doctorRecommendation)) {
        return res.status(400).json({
          success: false,
          message: "The doctor recommendation ID is invalid.",
        });
      }

      doctor = await User.findOne({
        _id: doctorRecommendation,
        role: "doctor",
        isActive: true,
      }).select("_id");

      if (!doctor) {
        return res.status(400).json({
          success: false,
          message: "The selected doctor recommendation is invalid or inactive.",
        });
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)) {
      return res.status(400).json({
        success: false,
        message: "Appointment date must use YYYY-MM-DD format.",
      });
    }

    const selectedDate = new Date(`${appointmentDate}T12:00:00+03:00`);

    if (
      Number.isNaN(selectedDate.getTime()) ||
      selectedDate.toISOString().slice(0, 10) !== appointmentDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment date.",
      });
    }

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Nairobi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    if (appointmentDate < today) {
      return res.status(400).json({
        success: false,
        message: "You cannot book a laboratory session in the past.",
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

    const laboratory = await LaboratoryProfile.findOne({
      _id: laboratoryId,
      isVerified: true,
      isAcceptingOrders: true,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Verified laboratory not found or not accepting bookings.",
      });
    }

    const test = await LaboratoryTest.findOne({
      _id: testId,
      laboratory: laboratory._id,
      isAvailable: true,
    });

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "The selected laboratory test is unavailable.",
      });
    }

    const availability = await LaboratoryAvailability.findOne({
      _id: availabilityId,
      laboratory: laboratory._id,
      dayOfWeek,
      isActive: true,
    });

    if (!availability) {
      return res.status(404).json({
        success: false,
        message: "The selected laboratory schedule is unavailable.",
      });
    }

    const slot = availability.timeSlots.id(timeSlotId);

    if (!slot || !slot.isAvailable) {
      return res.status(404).json({
        success: false,
        message: "The selected time slot is unavailable.",
      });
    }

    const dateStart = new Date(`${appointmentDate}T00:00:00+03:00`);

    const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

    const capacityFilter = {
      availability: availability._id,
      timeSlot: slot._id,
      appointmentDate: dateStart,
    };

    let capacityRecord =
      await LaboratorySessionCapacity.findOne(capacityFilter);

    if (!capacityRecord) {
      const existingBookings = await LaboratorySessionBooking.countDocuments({
        availability: availability._id,
        timeSlot: slot._id,
        appointmentDate: {
          $gte: dateStart,
          $lt: dateEnd,
        },
        status: {
          $in: ["pending", "confirmed"],
        },
      });

      try {
        capacityRecord = await LaboratorySessionCapacity.create({
          ...capacityFilter,
          bookedCount: existingBookings,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }

        capacityRecord =
          await LaboratorySessionCapacity.findOne(capacityFilter);
      }
    }

    if (!capacityRecord) {
      throw new Error("Could not initialize laboratory session capacity.");
    }

    const reservedCapacity = await LaboratorySessionCapacity.findOneAndUpdate(
      {
        _id: capacityRecord._id,
        bookedCount: {
          $lt: slot.capacity,
        },
      },
      {
        $inc: {
          bookedCount: 1,
        },
      },
      {
        new: true,
      },
    );

    if (!reservedCapacity) {
      return res.status(409).json({
        success: false,
        message: "This laboratory time slot is fully booked.",
      });
    }

    let booking;

    try {
      booking = await LaboratorySessionBooking.create({
        patient: req.user._id,
        laboratory: laboratory._id,
        test: test._id,
        availability: availability._id,
        timeSlot: slot._id,
        appointmentDate: dateStart,
        startTime: slot.startTime,
        endTime: slot.endTime,
        price: test.price,
        doctorRecommendation: doctor ? doctor._id : null,
        patientNotes: patientNotes || "",
      });
    } catch (error) {
      await LaboratorySessionCapacity.updateOne(
        {
          _id: reservedCapacity._id,
          bookedCount: {
            $gt: 0,
          },
        },
        {
          $inc: {
            bookedCount: -1,
          },
        },
      );

      throw error;
    }

    const patientMessage =
      `Your laboratory booking for ${test.testName} at ${laboratory.laboratoryName} ` +
      `on ${appointmentDate} from ${slot.startTime} to ${slot.endTime} ` +
      `has been received and is pending confirmation.`;

    const laboratoryMessage =
      `New laboratory booking request from ${req.user.name || "a patient"} ` +
      `for ${test.testName} on ${appointmentDate} ` +
      `from ${slot.startTime} to ${slot.endTime}. Please review the request.`;

    await Promise.all([
      sendBookingNotification({
        userId: req.user._id,
        event: "laboratory-session-booking-created",
        subject: "Laboratory Booking Received",
        message: patientMessage,
        smsMessage: patientMessage,
      }),
      sendBookingNotification({
        userId: laboratory.user,
        event: "laboratory-session-booking-created",
        subject: "New Laboratory Booking Request",
        message: laboratoryMessage,
        smsMessage: laboratoryMessage,
      }),
    ]);

    return res.status(201).json({
      success: true,
      message: "Laboratory session booked successfully.",
      booking,
    });
  } catch (error) {
    console.error("Create laboratory session booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to book laboratory session.",
    });
  }
};

export const getMyLaboratorySessionBookings = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their laboratory bookings.",
      });
    }

    const bookings = await LaboratorySessionBooking.find({
      patient: req.user._id,
    })
      .populate({
        path: "laboratory",
        select: "laboratoryName phone email address",
      })
      .populate({
        path: "test",
        select: "testName description category",
      })
      .sort({ appointmentDate: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Your laboratory session bookings retrieved successfully.",
      total: bookings.length,
      bookings,
    });
  } catch (error) {
    console.error("Get patient laboratory bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your laboratory bookings.",
    });
  }
};

export const getLaboratorySessionBookingById = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their laboratory bookings.",
      });
    }

    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory booking ID.",
      });
    }

    const booking = await LaboratorySessionBooking.findOne({
      _id: bookingId,
      patient: req.user._id,
    })
      .populate({
        path: "laboratory",
        select: "laboratoryName phone email address",
      })
      .populate({
        path: "test",
        select: "testName description category",
      })
      .populate({
        path: "patient",
        select: "firstName lastName email phone",
      })
      .lean();

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Laboratory booking not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Laboratory booking retrieved successfully.",
      booking,
    });
  } catch (error) {
    console.error("Get laboratory booking by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory booking.",
    });
  }
};

export const cancelLaboratorySessionBooking = async (req, res) => {
  let session;

  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel laboratory bookings.",
      });
    }

    const { bookingId } = req.params;
    const { cancellationReason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory booking ID.",
      });
    }

    if (
      cancellationReason !== undefined &&
      (typeof cancellationReason !== "string" ||
        cancellationReason.trim().length > 500)
    ) {
      return res.status(400).json({
        success: false,
        message: "Cancellation reason must not exceed 500 characters.",
      });
    }

    session = await mongoose.startSession();

    let booking;

    await session.withTransaction(async () => {
      booking = await updateBookingAndReleaseCapacity({
        filter: {
          _id: bookingId,
          patient: req.user._id,
          status: { $in: ["pending", "confirmed"] },
        },
        update: {
          $set: {
            status: "cancelled",
            cancellationReason: cancellationReason?.trim() || "",
          },
        },
        session,
      });
    });

    if (!booking) {
      const existingBooking = await LaboratorySessionBooking.findOne({
        _id: bookingId,
        patient: req.user._id,
      });

      if (!existingBooking) {
        return res.status(404).json({
          success: false,
          message: "Laboratory booking not found.",
        });
      }

      return res.status(400).json({
        success: false,
        message: `This booking cannot be cancelled because its status is ${existingBooking.status}.`,
      });
    }

    await booking.populate([
      { path: "laboratory", select: "laboratoryName user" },
      { path: "test", select: "testName" },
    ]);

    const appointmentDate = new Date(
      booking.appointmentDate,
    ).toLocaleDateString("en-KE");

    const testName = booking.test?.testName || "Laboratory test";
    const laboratoryName =
      booking.laboratory?.laboratoryName || "Your laboratory";
    const reason = booking.cancellationReason || "No reason provided";

    const laboratoryMessage =
      `A patient has cancelled a laboratory booking at ${laboratoryName}. ` +
      `Test: ${testName}. Date: ${appointmentDate}. ` +
      `Time: ${booking.startTime} - ${booking.endTime}. Reason: ${reason}.`;

    const patientMessage =
      `Your laboratory booking for ${testName} at ${laboratoryName} ` +
      `on ${appointmentDate} from ${booking.startTime} to ${booking.endTime} ` +
      `has been successfully cancelled. Reason: ${reason}.`;

    const notifications = [
      sendBookingNotification({
        userId: req.user._id,
        event: "laboratory-session-booking-cancelled-confirmation",
        subject: "Laboratory Booking Cancellation Confirmed",
        message: patientMessage,
        smsMessage:
          `Dopest Doc: Your ${testName} booking at ${laboratoryName} ` +
          `on ${appointmentDate} has been cancelled. Reason: ${reason}.`,
      }),
    ];

    if (booking.laboratory?.user) {
      notifications.push(
        sendBookingNotification({
          userId: booking.laboratory.user,
          event: "laboratory-session-booking-cancelled",
          subject: "Laboratory Booking Cancelled",
          message: laboratoryMessage,
          smsMessage:
            `Booking cancelled: ${testName} on ${appointmentDate}, ` +
            `${booking.startTime}-${booking.endTime}. Reason: ${reason}.`,
        }),
      );
    }

    await Promise.all(notifications);

    return res.status(200).json({
      success: true,
      message: "Laboratory session booking cancelled successfully.",
      booking,
    });
  } catch (error) {
    console.error("Cancel laboratory session booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel laboratory session booking.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

export const getLaboratoryIncomingSessionBookings = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can view incoming bookings.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const bookings = await LaboratorySessionBooking.find({
      laboratory: laboratory._id,
    })
      .populate({
        path: "patient",
        select: "firstName lastName email phone",
      })
      .populate({
        path: "test",
        select: "testName description category",
      })
      .sort({ appointmentDate: 1, startTime: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Incoming laboratory session bookings retrieved successfully.",
      total: bookings.length,
      bookings,
    });
  } catch (error) {
    console.error("Get laboratory incoming bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve incoming laboratory bookings.",
    });
  }
};

export const confirmLaboratorySessionBooking = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can confirm bookings.",
      });
    }

    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory booking ID.",
      });
    }

    const laboratory = await LaboratoryProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!laboratory) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const booking = await LaboratorySessionBooking.findOne({
      _id: bookingId,
      laboratory: laboratory._id,
    }).populate("test", "testName");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Laboratory booking not found.",
      });
    }

    if (booking.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: `Only pending bookings can be confirmed. Current status: ${booking.status}.`,
      });
    }

    booking.status = "confirmed";
    booking.confirmedAt = new Date();

    await booking.save();

    const formattedDate = new Intl.DateTimeFormat("en-KE", {
      timeZone: "Africa/Nairobi",
      dateStyle: "long",
    }).format(booking.appointmentDate);

    const testName = booking.test?.testName || "your laboratory test";

    const patientMessage =
      `Your laboratory booking for ${testName} at ${laboratory.laboratoryName} ` +
      `on ${formattedDate} from ${booking.startTime} to ${booking.endTime} ` +
      `has been confirmed.`;

    const laboratoryMessage =
      `The booking for ${testName} on ${formattedDate} ` +
      `from ${booking.startTime} to ${booking.endTime} ` +
      `has been successfully confirmed.`;

    await Promise.all([
      sendBookingNotification({
        userId: booking.patient,
        event: "laboratory-session-booking-confirmed",
        subject: "Laboratory Booking Confirmed",
        message: patientMessage,
        smsMessage: patientMessage,
      }),

      sendBookingNotification({
        userId: req.user._id,
        event: "laboratory-session-booking-confirmed",
        subject: "Laboratory Booking Confirmation Recorded",
        message: laboratoryMessage,
        smsMessage:
          `Dopest Doc: Booking confirmed for ${testName} on ${formattedDate}, ` +
          `${booking.startTime}-${booking.endTime}.`,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Laboratory session booking confirmed successfully.",
      booking,
    });
  } catch (error) {
    console.error("Confirm laboratory session booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to confirm laboratory session booking.",
    });
  }
};

export const rejectLaboratorySessionBooking = async (req, res) => {
  let session;

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can reject session bookings.",
      });
    }

    const { bookingId } = req.params;
    const { rejectionReason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (
      typeof rejectionReason !== "string" ||
      !rejectionReason.trim() ||
      rejectionReason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "A rejection reason between 1 and 500 characters is required.",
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

    session = await mongoose.startSession();

    let booking;

    await session.withTransaction(async () => {
      booking = await updateBookingAndReleaseCapacity({
        filter: {
          _id: bookingId,
          laboratory: laboratory._id,
          status: "pending",
        },
        update: {
          $set: {
            status: "rejected",
            rejectionReason: rejectionReason.trim(),
          },
        },
        session,
      });
    });

    if (!booking) {
      const existingBooking = await LaboratorySessionBooking.findOne({
        _id: bookingId,
        laboratory: laboratory._id,
      });

      if (!existingBooking) {
        return res.status(404).json({
          success: false,
          message: "Laboratory session booking not found.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Only pending bookings can be rejected.",
      });
    }

    await booking.populate("test", "testName");

    const testName = booking.test?.testName || "your laboratory test";

    const message =
      `Your laboratory booking for ${testName} at ${laboratory.laboratoryName} ` +
      `has been rejected. Reason: ${booking.rejectionReason}`;

    await sendBookingNotification({
      userId: booking.patient,
      event: "laboratory-session-booking-rejected",
      subject: "Laboratory Booking Rejected",
      message,
      smsMessage: message,
    });

    return res.status(200).json({
      success: true,
      message: "Laboratory session booking rejected successfully.",
      booking,
    });
  } catch (error) {
    console.error("Reject laboratory session booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject laboratory session booking.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

export const completeLaboratorySessionBooking = async (req, res) => {
  let session;

  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can complete session bookings.",
      });
    }

    const { bookingId } = req.params;
    const { laboratoryNotes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (
      laboratoryNotes !== undefined &&
      (typeof laboratoryNotes !== "string" ||
        laboratoryNotes.trim().length > 1000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Laboratory notes must not exceed 1000 characters.",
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

    const updateFields = {
      status: "completed",
      completedAt: new Date(),
    };

    if (laboratoryNotes !== undefined) {
      updateFields.laboratoryNotes = laboratoryNotes.trim();
    }

    session = await mongoose.startSession();

    let booking;

    await session.withTransaction(async () => {
      booking = await updateBookingAndReleaseCapacity({
        filter: {
          _id: bookingId,
          laboratory: laboratory._id,
          status: "confirmed",
        },
        update: {
          $set: updateFields,
        },
        session,
      });
    });

    if (!booking) {
      const existingBooking = await LaboratorySessionBooking.findOne({
        _id: bookingId,
        laboratory: laboratory._id,
      });

      if (!existingBooking) {
        return res.status(404).json({
          success: false,
          message: "Laboratory session booking not found.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Only confirmed bookings can be completed.",
      });
    }

    await booking.populate([
      {
        path: "patient",
        select: "name",
      },
      {
        path: "test",
        select: "testName",
      },
    ]);

    const appointmentDate = new Date(
      booking.appointmentDate,
    ).toLocaleDateString("en-KE");

    const testName = booking.test?.testName || "your laboratory test";
    const laboratoryName = laboratory.laboratoryName;

    const patientMessage =
      `Your laboratory booking for ${testName} at ${laboratoryName} ` +
      `scheduled for ${appointmentDate} (${booking.startTime} - ${booking.endTime}) ` +
      `has been completed.` +
      (booking.laboratoryNotes
        ? ` Laboratory notes: ${booking.laboratoryNotes}`
        : "");

    const laboratoryMessage =
      `The laboratory session booking for ${testName} ` +
      `scheduled for ${appointmentDate} (${booking.startTime} - ${booking.endTime}) ` +
      `has been marked as completed.`;

    await Promise.all([
      sendBookingNotification({
        userId: booking.patient._id,
        event: "laboratory-session-booking-completed",
        subject: "Laboratory Booking Completed",
        message: patientMessage,
        smsMessage: `Your ${testName} booking at ${laboratoryName} has been completed.`,
      }),

      sendBookingNotification({
        userId: req.user._id,
        event: "laboratory-session-booking-completed",
        subject: "Laboratory Session Marked Completed",
        message: laboratoryMessage,
        smsMessage:
          `Dopest Doc: The ${testName} session on ${appointmentDate} ` +
          `has been marked as completed.`,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Laboratory session booking completed successfully.",
      booking,
    });
  } catch (error) {
    console.error("Complete laboratory session booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to complete laboratory session booking.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

export const getLaboratorySessionBookingStats = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can access these statistics.",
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

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Nairobi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const startOfToday = new Date(`${today}T00:00:00+03:00`);
    const startOfTomorrow = new Date(
      startOfToday.getTime() + 24 * 60 * 60 * 1000,
    );

    const statuses = [
      "pending",
      "confirmed",
      "rejected",
      "cancelled",
      "completed",
    ];

    const [totalBookings, statusCounts, todayBookings] = await Promise.all([
      LaboratorySessionBooking.countDocuments({
        laboratory: laboratory._id,
      }),

      LaboratorySessionBooking.aggregate([
        {
          $match: {
            laboratory: laboratory._id,
          },
        },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      LaboratorySessionBooking.countDocuments({
        laboratory: laboratory._id,
        appointmentDate: {
          $gte: startOfToday,
          $lt: startOfTomorrow,
        },
      }),
    ]);

    const statistics = {
      totalBookings,
      todayBookings,
      pendingBookings: 0,
      confirmedBookings: 0,
      rejectedBookings: 0,
      cancelledBookings: 0,
      completedBookings: 0,
    };

    statusCounts.forEach(({ _id, count }) => {
      if (statuses.includes(_id)) {
        statistics[`${_id}Bookings`] = count;
      }
    });

    return res.status(200).json({
      success: true,
      statistics,
    });
  } catch (error) {
    console.error("Get laboratory session booking stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory booking statistics.",
    });
  }
};

export const getMyLaboratorySessionBookingStats = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can access their booking statistics.",
      });
    }

    const patientId = req.user._id;

    const [totalBookings, statusCounts] = await Promise.all([
      LaboratorySessionBooking.countDocuments({
        patient: patientId,
      }),

      LaboratorySessionBooking.aggregate([
        {
          $match: {
            patient: new mongoose.Types.ObjectId(patientId),
          },
        },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const statistics = {
      totalBookings,
      pendingBookings: 0,
      confirmedBookings: 0,
      rejectedBookings: 0,
      cancelledBookings: 0,
      completedBookings: 0,
    };

    statusCounts.forEach(({ _id, count }) => {
      if (statistics[`${_id}Bookings`] !== undefined) {
        statistics[`${_id}Bookings`] = count;
      }
    });

    return res.status(200).json({
      success: true,
      statistics,
    });
  } catch (error) {
    console.error("Get patient laboratory session booking stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your laboratory booking statistics.",
    });
  }
};
