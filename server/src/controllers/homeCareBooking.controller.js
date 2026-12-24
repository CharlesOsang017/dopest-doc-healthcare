import mongoose from "mongoose";
import HomeCareBooking from "../models/homeCareBooking.model.js";
import HomeCareService from "../models/homeCareService.model.js";
import { homeCareBookingSchema } from "../schemas.js";
import Notification from "../models/notification.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

export const createHomeCareBooking = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can book home care services.",
      });
    }

    const validation = homeCareBookingSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const { serviceId, ...bookingData } = validation.data;

    const service = await HomeCareService.findOne({
      _id: serviceId,
      isActive: true,
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Active home care service not found.",
      });
    }

    const booking = await HomeCareBooking.create({
      patient: req.user._id,
      provider: service.provider,
      service: service._id,
      ...bookingData,
    });

    await notifyUser({
      userId: service.provider,
      event: "home-care-booking-created",
      subject: "New Home Care Booking - Dopest Doc Healthcare",
      message:
        "A patient has submitted a new home care booking. Please log in to Dopest Doc Healthcare to review and respond.",
      smsMessage:
        "New home care booking received. Please log in to Dopest Doc Healthcare to review and respond.",
    });

    return res.status(201).json({
      success: true,
      message: "Home care booking created successfully.",
      booking,
    });
  } catch (error) {
    console.error("Create home care booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create home care booking.",
    });
  }
};

export const getMyHomeCareBookings = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can access their home care bookings.",
      });
    }

    const bookings = await HomeCareBooking.find({
      patient: req.user._id,
    })
      .populate("service", "name category price currency")
      .populate("provider", "name email phone")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error) {
    console.error("Get patient home care bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve home care bookings.",
    });
  }
};

export const getProviderHomeCareBookings = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access provider home care bookings.",
      });
    }

    const bookings = await HomeCareBooking.find({
      provider: req.user._id,
    })
      .populate("patient", "name email phone")
      .populate("service", "name category price currency")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error) {
    console.error("Get provider home care bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve provider home care bookings.",
    });
  }
};

export const acceptHomeCareBooking = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can accept home care bookings.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const booking = await HomeCareBooking.findOneAndUpdate(
      {
        _id: req.params.bookingId,
        provider: req.user._id,
        status: "pending",
      },
      {
        $set: {
          status: "accepted",
          respondedAt: new Date(),
        },
      },
      { new: true, runValidators: true },
    )
      .populate("patient", "name email phone")
      .populate("service", "name category price currency");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Pending home care booking not found.",
      });
    }

    try {
      const notification = await Notification.create({
        recipient: booking.patient._id,
        sender: req.user._id,
        type: "home-care-update",
        title: "Home care booking accepted",
        message: "Your home care booking has been accepted by the provider.",
        relatedHomeCareBooking: booking._id,
      });

      const io = req.app.get("io");

      if (io) {
        io.to(`user:${booking.patient._id}`).emit(
          "notification:home-care-update",
          notification,
        );
      }
    } catch (notificationError) {
      console.error(
        "Home care acceptance notification error:",
        notificationError,
      );
    }

    await notifyUser({
      userId: booking.patient._id,
      event: "home-care-booking-accepted",
      subject: "Home Care Booking Accepted - Dopest Doc Healthcare",
      message:
        "Your home care booking has been accepted by the provider. Please log in to Dopest Doc Healthcare for details.",
      smsMessage:
        "Your home care booking has been accepted. Please check Dopest Doc Healthcare for details.",
    });

    return res.status(200).json({
      success: true,
      message: "Home care booking accepted successfully.",
      booking,
    });
  } catch (error) {
    console.error("Accept home care booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to accept home care booking.",
    });
  }
};

export const rejectHomeCareBooking = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can reject home care bookings.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const providerNotes =
      typeof req.body?.providerNotes === "string"
        ? req.body.providerNotes.trim()
        : "";

    if (providerNotes.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Provider notes cannot exceed 1000 characters.",
      });
    }

    const booking = await HomeCareBooking.findOneAndUpdate(
      {
        _id: req.params.bookingId,
        provider: req.user._id,
        status: "pending",
      },
      {
        $set: {
          status: "rejected",
          providerNotes,
          respondedAt: new Date(),
        },
      },
      { new: true, runValidators: true },
    );

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Pending home care booking not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Home care booking rejected successfully.",
      booking,
    });
  } catch (error) {
    console.error("Reject home care booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject home care booking.",
    });
  }
};

export const startHomeCareVisit = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can start home care visits.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const booking = await HomeCareBooking.findOneAndUpdate(
      {
        _id: req.params.bookingId,
        provider: req.user._id,
        status: "accepted",
      },
      {
        $set: {
          status: "in-progress",
          startedAt: new Date(),
        },
      },
      { new: true, runValidators: true },
    ).populate("patient", "name email phone");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Accepted home care booking not found.",
      });
    }

    await notifyUser({
      userId: booking.patient._id,
      event: "home-care-visit-started",
      subject: "Home Care Visit Started - Dopest Doc Healthcare",
      message:
        "Your assigned provider has started your home care visit. Please log in to Dopest Doc Healthcare for details.",
      smsMessage:
        "Your home care visit has started. Your assigned provider is attending to your booking.",
    });

    return res.status(200).json({
      success: true,
      message: "Home care visit started successfully.",
      booking,
    });
  } catch (error) {
    console.error("Start home care visit error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to start home care visit.",
    });
  }
};

export const completeHomeCareVisit = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can complete home care visits.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const booking = await HomeCareBooking.findOneAndUpdate(
      {
        _id: req.params.bookingId,
        provider: req.user._id,
        status: "in-progress",
      },
      {
        $set: {
          status: "completed",
          completedAt: new Date(),
        },
      },
      { new: true, runValidators: true },
    ).populate("patient", "name email phone");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "In-progress home care booking not found.",
      });
    }

    await notifyUser({
      userId: booking.patient._id,
      event: "home-care-visit-completed",
      subject: "Home Care Visit Completed - Dopest Doc Healthcare",
      message:
        "Your home care visit has been marked as completed by your provider.",
      smsMessage:
        "Your home care visit has been completed. Thank you for using Dopest Doc Healthcare.",
    });

    return res.status(200).json({
      success: true,
      message: "Home care visit completed successfully.",
      booking,
    });
  } catch (error) {
    console.error("Complete home care visit error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to complete home care visit.",
    });
  }
};

export const cancelHomeCareBooking = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel home care bookings.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const booking = await HomeCareBooking.findOneAndUpdate(
      {
        _id: req.params.bookingId,
        patient: req.user._id,
        status: "pending",
      },
      {
        $set: {
          status: "cancelled",
          cancelledAt: new Date(),
        },
      },
      { new: true, runValidators: true },
    ).populate("provider", "name email phone");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Pending home care booking not found.",
      });
    }

    await notifyUser({
      userId: booking.provider._id,
      event: "home-care-booking-cancelled",
      subject: "Home Care Booking Cancelled - Dopest Doc Healthcare",
      message:
        "A patient has cancelled their pending home care booking. Please log in to Dopest Doc Healthcare for details.",
      smsMessage: "A patient has cancelled their pending home care booking.",
    });

    return res.status(200).json({
      success: true,
      message: "Home care booking cancelled successfully.",
      booking,
    });
  } catch (error) {
    console.error("Cancel home care booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel home care booking.",
    });
  }
};
