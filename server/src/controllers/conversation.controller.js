import mongoose from "mongoose";
import Appointment from "../models/appointment.model.js";
import Conversation from "../models/conversation.model.js";

export const createOrGetConversation = async (req, res) => {
  try {
    const { appointmentId } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        message: "Valid appointment ID is required.",
      });
    }

    const appointment = await Appointment.findById(appointmentId);

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    const userId = req.user._id.toString();

    const isPatient = appointment.patient.toString() === userId;
    const isDoctor = appointment.doctor.toString() === userId;

    if (!isPatient && !isDoctor) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this appointment.",
      });
    }

    if (!["confirmed", "completed"].includes(appointment.status)) {
      return res.status(400).json({
        success: false,
        message:
          "Conversations are available only for confirmed or completed appointments.",
      });
    }

    let conversation = await Conversation.findOne({
      appointment: appointment._id,
    });

    let created = false;

    if (!conversation) {
      try {
        conversation = await Conversation.create({
          appointment: appointment._id,
          patient: appointment.patient,
          doctor: appointment.doctor,
        });

        created = true;
      } catch (creationError) {
        // Another request may have created the conversation first.
        if (creationError.code !== 11000) {
          throw creationError;
        }

        conversation = await Conversation.findOne({
          appointment: appointment._id,
        });

        if (!conversation) {
          throw creationError;
        }
      }
    }

    return res.status(created ? 201 : 200).json({
      success: true,
      message: created
        ? "Conversation created successfully."
        : "Conversation retrieved successfully.",
      conversation,
    });
  } catch (error) {
    console.error("Create or get conversation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve conversation.",
    });
  }
};

export const getMyConversations = async (req, res) => {
  try {
    const userId = req.user._id;

    const filter =
      req.user.role === "patient"
        ? { patient: userId }
        : req.user.role === "doctor"
          ? { doctor: userId }
          : null;

    if (!filter) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can access conversations.",
      });
    }

    const conversations = await Conversation.find(filter)
      .populate("patient", "name email phone")
      .populate("doctor", "name email phone")
      .populate(
        "appointment",
        "appointmentDate startTime endTime consultationType status",
      )
      .sort({ lastMessageAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: conversations.length,
      conversations,
    });
  } catch (error) {
    console.error("Get conversations error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve conversations.",
    });
  }
};

export const getConversationById = async (req, res) => {
  try {
    const { conversationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID.",
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    })
      .populate("patient", "name email phone")
      .populate("doctor", "name email phone")
      .populate(
        "appointment",
        "appointmentDate startTime endTime consultationType status",
      )
      .lean();

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    return res.status(200).json({
      success: true,
      conversation,
    });
  } catch (error) {
    console.error("Get conversation by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve conversation.",
    });
  }
};
