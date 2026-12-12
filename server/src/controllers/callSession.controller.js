import mongoose from "mongoose";
import Appointment from "../models/appointment.model.js";
import CallSession from "../models/callSession.model.js";
import Notification from "../models/notification.model.js";

export const initiateCall = async (req, res) => {
  try {
    const { appointmentId, callType } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid appointment ID.",
      });
    }

    if (!["audio", "video"].includes(callType)) {
      return res.status(400).json({
        success: false,
        message: "Call type must be audio or video.",
      });
    }

    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can initiate calls.",
      });
    }

    const appointment = await Appointment.findOne({
      _id: appointmentId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (
      appointment.status !== "confirmed" &&
      appointment.status !== "completed"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Calls are only available for confirmed or completed appointments.",
      });
    }

    if (appointment.consultationType !== "online") {
      return res.status(400).json({
        success: false,
        message: "Calls are only available for online appointments.",
      });
    }

    const callSession = await CallSession.create({
      appointment: appointment._id,
      patient: appointment.patient,
      doctor: appointment.doctor,
      initiatedBy: req.user._id,
      callType,
      status: "ringing",
      startedAt: new Date(),
    });

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("appointment");

    const receiverId =
      appointment.patient.toString() === req.user._id.toString()
        ? appointment.doctor
        : appointment.patient;

    const io = req.app.get("io");

    // Create a persistent incoming-call notification.
    try {
      const notification = await Notification.create({
        recipient: receiverId,
        sender: req.user._id,
        type: "incoming-call",
        title: "Incoming call",
        message: `You have an incoming ${callType} call.`,
        relatedCall: callSession._id,
      });

      if (io) {
        io.to(`user:${receiverId.toString()}`).emit("notification:new-call", {
          notificationId: notification._id,
          type: notification.type,
          title: notification.title,
          message: notification.message,
          callId: callSession._id,
          callType,
          sender: populatedCall.initiatedBy,
          createdAt: notification.createdAt,
        });
      }
    } catch (notificationError) {
      console.error("Incoming call notification error:", notificationError);
    }

    // Notify the other participant if they are connected.
    if (io) {
      io.to(`user:${receiverId.toString()}`).emit(
        "call:incoming",
        populatedCall,
      );
    }

    return res.status(201).json({
      success: true,
      message: "Call initiated successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Initiate call error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to initiate call.",
    });
  }
};

export const getMyCallSessions = async (req, res) => {
  try {
    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can access call history.",
      });
    }

    const filter =
      req.user.role === "doctor"
        ? { doctor: req.user._id }
        : { patient: req.user._id };

    const callSessions = await CallSession.find(filter)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("appointment")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: callSessions.length,
      callSessions,
    });
  } catch (error) {
    console.error("Get call history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve call history.",
    });
  }
};

export const getCallSessionById = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findOne({
      _id: callId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    })
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("endedBy", "name role")
      .populate("appointment");

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    return res.status(200).json({
      success: true,
      callSession,
    });
  } catch (error) {
    console.error("Get call session error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve call session.",
    });
  }
};

export const acceptCall = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findById(callId);

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    const isParticipant =
      callSession.patient.toString() === req.user._id.toString() ||
      callSession.doctor.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to accept this call.",
      });
    }

    if (callSession.initiatedBy.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot accept a call you initiated.",
      });
    }

    if (callSession.status !== "ringing") {
      return res.status(400).json({
        success: false,
        message: "This call is no longer available to accept.",
      });
    }

    callSession.status = "accepted";
    callSession.answeredAt = new Date();

    await callSession.save();

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("appointment");

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${callSession.initiatedBy.toString()}`).emit(
        "call:accepted",
        populatedCall,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Call accepted successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Accept call error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to accept call.",
    });
  }
};

export const rejectCall = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findById(callId);

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    const isParticipant =
      callSession.patient.toString() === req.user._id.toString() ||
      callSession.doctor.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to reject this call.",
      });
    }

    if (callSession.initiatedBy.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot reject a call you initiated.",
      });
    }

    if (callSession.status !== "ringing") {
      return res.status(400).json({
        success: false,
        message: "This call is no longer available to reject.",
      });
    }

    callSession.status = "rejected";
    callSession.endedAt = new Date();
    callSession.endedBy = req.user._id;
    callSession.endReason = "rejected";

    await callSession.save();

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("endedBy", "name role")
      .populate("appointment");

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${callSession.initiatedBy.toString()}`).emit(
        "call:rejected",
        populatedCall,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Call rejected successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Reject call error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject call.",
    });
  }
};

export const cancelCall = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findById(callId);

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    if (callSession.initiatedBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Only the caller can cancel this call.",
      });
    }

    if (callSession.status !== "ringing") {
      return res.status(400).json({
        success: false,
        message: "Only ringing calls can be cancelled.",
      });
    }

    callSession.status = "cancelled";
    callSession.endedAt = new Date();
    callSession.endedBy = req.user._id;
    callSession.endReason = "cancelled";

    await callSession.save();

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("endedBy", "name role")
      .populate("appointment");

    const io = req.app.get("io");

    const receiver =
      callSession.patient.toString() === req.user._id.toString()
        ? callSession.doctor
        : callSession.patient;

    if (io) {
      io.to(`user:${receiver.toString()}`).emit(
        "call:cancelled",
        populatedCall,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Call cancelled successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Cancel call error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel call.",
    });
  }
};

export const endCall = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findById(callId);

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    const isParticipant =
      callSession.patient.toString() === req.user._id.toString() ||
      callSession.doctor.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to end this call.",
      });
    }

    if (callSession.status !== "accepted") {
      return res.status(400).json({
        success: false,
        message: "Only accepted calls can be ended.",
      });
    }

    const endedAt = new Date();

    callSession.status = "ended";
    callSession.endedAt = endedAt;
    callSession.endedBy = req.user._id;
    callSession.endReason = "completed";
    callSession.duration = callSession.answeredAt
      ? Math.max(
          0,
          Math.floor(
            (endedAt.getTime() - callSession.answeredAt.getTime()) / 1000,
          ),
        )
      : 0;

    await callSession.save();

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("endedBy", "name role")
      .populate("appointment");

    const receiver =
      callSession.patient.toString() === req.user._id.toString()
        ? callSession.doctor
        : callSession.patient;

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${receiver.toString()}`).emit("call:ended", populatedCall);
    }

    return res.status(200).json({
      success: true,
      message: "Call ended successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("End call error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to end call.",
    });
  }
};

export const markCallAsMissed = async (req, res) => {
  try {
    const { callId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const callSession = await CallSession.findById(callId);

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    if (callSession.initiatedBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Only the caller can mark this call as missed.",
      });
    }

    if (callSession.status !== "ringing") {
      return res.status(400).json({
        success: false,
        message: "Only ringing calls can be marked as missed.",
      });
    }

    callSession.status = "missed";
    callSession.endedAt = new Date();
    callSession.endReason = "missed";

    await callSession.save();

    const receiverId =
      callSession.patient.toString() === req.user._id.toString()
        ? callSession.doctor
        : callSession.patient;

    const populatedCall = await CallSession.findById(callSession._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("appointment");

    const io = req.app.get("io");

    // Create a persistent missed-call notification for the recipient.
    try {
      const notification = await Notification.create({
        recipient: receiverId,
        sender: callSession.initiatedBy,
        type: "missed-call",
        title: "Missed call",
        message: `You missed an ${callSession.callType} call.`,
        relatedCall: callSession._id,
      });

      if (io) {
        io.to(`user:${receiverId.toString()}`).emit(
          "notification:missed-call",
          {
            notificationId: notification._id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            callId: callSession._id,
            createdAt: notification.createdAt,
          },
        );
      }
    } catch (notificationError) {
      console.error("Missed call notification error:", notificationError);
    }

    if (io) {
      io.to(`user:${callSession.initiatedBy.toString()}`).emit(
        "call:missed",
        populatedCall,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Call marked as missed successfully.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Mark call as missed error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to mark call as missed.",
    });
  }
};
