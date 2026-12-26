import mongoose from "mongoose";
import crypto from "crypto";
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

    const {
      status,
      callType,
      startDate,
      endDate,
      page = "1",
      limit = "10",
    } = req.query;

    const pageNumber = Number(page);
    const limitNumber = Number(limit);

    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      !Number.isInteger(limitNumber) ||
      limitNumber < 1 ||
      limitNumber > 100
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Page must be a positive integer and limit must be between 1 and 100.",
      });
    }

    const filter =
      req.user.role === "doctor"
        ? { doctor: req.user._id }
        : { patient: req.user._id };

    const allowedStatuses = [
      "initiated",
      "ringing",
      "accepted",
      "rejected",
      "missed",
      "ended",
      "cancelled",
    ];

    if (status) {
      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid call status filter.",
        });
      }

      filter.status = status;
    }

    if (callType) {
      if (!["audio", "video"].includes(callType)) {
        return res.status(400).json({
          success: false,
          message: "Invalid call type filter.",
        });
      }

      filter.callType = callType;
    }

    if (startDate || endDate) {
      const dateFilter = {};

      if (startDate) {
        const start = new Date(`${startDate}T00:00:00.000Z`);

        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
          Number.isNaN(start.getTime()) ||
          start.toISOString().slice(0, 10) !== startDate
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid start date. Use YYYY-MM-DD.",
          });
        }

        dateFilter.$gte = start;
      }

      if (endDate) {
        const end = new Date(`${endDate}T23:59:59.999Z`);

        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
          Number.isNaN(end.getTime()) ||
          end.toISOString().slice(0, 10) !== endDate
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid end date. Use YYYY-MM-DD.",
          });
        }

        dateFilter.$lte = end;
      }

      if (
        dateFilter.$gte &&
        dateFilter.$lte &&
        dateFilter.$gte > dateFilter.$lte
      ) {
        return res.status(400).json({
          success: false,
          message: "Start date cannot be after end date.",
        });
      }

      filter.createdAt = dateFilter;
    }

    const skip = (pageNumber - 1) * limitNumber;

    const [callSessions, total] = await Promise.all([
      CallSession.find(filter)
        .populate("patient", "name role")
        .populate("doctor", "name role")
        .populate("initiatedBy", "name role")
        .populate("appointment")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      CallSession.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNumber);

    return res.status(200).json({
      success: true,
      count: callSessions.length,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages,
        hasNextPage: pageNumber < totalPages,
        hasPreviousPage: pageNumber > 1 && total > 0,
      },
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

    const io = req.app.get("io");

    if (io) {
      const callRoom = `call:${callSession._id.toString()}`;
      const patientRoom = `user:${callSession.patient.toString()}`;
      const doctorRoom = `user:${callSession.doctor.toString()}`;

      // Notify both participants without duplicate delivery.
      io.to(callRoom)
        .to(patientRoom)
        .to(doctorRoom)
        .emit("call:ended", populatedCall);

      // Remove all connected sockets from the terminated call room.
      io.in(callRoom).socketsLeave(callRoom);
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

export const getCallSessionStats = async (req, res) => {
  try {
    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can access call statistics.",
      });
    }

    const filter =
      req.user.role === "doctor"
        ? { doctor: req.user._id }
        : { patient: req.user._id };

    const { startDate, endDate, period = "daily" } = req.query;

    if (!["daily", "weekly"].includes(period)) {
      return res.status(400).json({
        success: false,
        message: "Period must be either daily or weekly.",
      });
    }

    const isValidDate = (date) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return false;
      }

      const parsedDate = new Date(`${date}T00:00:00.000Z`);

      return (
        !Number.isNaN(parsedDate.getTime()) &&
        parsedDate.toISOString().slice(0, 10) === date
      );
    };

    if (
      (startDate && !isValidDate(startDate)) ||
      (endDate && !isValidDate(endDate))
    ) {
      return res.status(400).json({
        success: false,
        message: "Dates must be valid and use YYYY-MM-DD format.",
      });
    }

    if (startDate && endDate && startDate > endDate) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be after end date.",
      });
    }

    const statsFilter = { ...filter };

    if (startDate || endDate) {
      statsFilter.createdAt = {};

      if (startDate) {
        statsFilter.createdAt.$gte = new Date(`${startDate}T00:00:00.000Z`);
      }

      if (endDate) {
        statsFilter.createdAt.$lte = new Date(`${endDate}T23:59:59.999Z`);
      }
    }

    const stats = await CallSession.aggregate([
      { $match: statsFilter },
      {
        $group: {
          _id: null,
          totalCalls: { $sum: 1 },

          initiatedCalls: {
            $sum: { $cond: [{ $eq: ["$status", "initiated"] }, 1, 0] },
          },
          ringingCalls: {
            $sum: { $cond: [{ $eq: ["$status", "ringing"] }, 1, 0] },
          },
          acceptedCalls: {
            $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] },
          },

          completedCalls: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "ended"] },
                    { $eq: ["$endReason", "completed"] },
                  ],
                },
                1,
                0,
              ],
            },
          },

          missedCalls: {
            $sum: { $cond: [{ $eq: ["$status", "missed"] }, 1, 0] },
          },
          rejectedCalls: {
            $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
          },
          cancelledCalls: {
            $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] },
          },

          audioCalls: {
            $sum: { $cond: [{ $eq: ["$callType", "audio"] }, 1, 0] },
          },
          videoCalls: {
            $sum: { $cond: [{ $eq: ["$callType", "video"] }, 1, 0] },
          },

          totalDuration: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "ended"] },
                    { $eq: ["$endReason", "completed"] },
                  ],
                },
                { $ifNull: ["$duration", 0] },
                0,
              ],
            },
          },

          connectionFailedCalls: {
            $sum: {
              $cond: [{ $eq: ["$endReason", "connection-failed"] }, 1, 0],
            },
          },

          totalConnectionAttempts: {
            $sum: { $ifNull: ["$quality.connectionAttempts", 0] },
          },
          totalDisconnections: {
            $sum: { $ifNull: ["$quality.disconnections", 0] },
          },
          totalReconnections: {
            $sum: { $ifNull: ["$quality.reconnections", 0] },
          },

          totalQualityIssues: {
            $sum: {
              $size: { $ifNull: ["$quality.qualityIssues", []] },
            },
          },

          callsWithQualityIssues: {
            $sum: {
              $cond: [
                {
                  $gt: [
                    {
                      $size: {
                        $ifNull: ["$quality.qualityIssues", []],
                      },
                    },
                    0,
                  ],
                },
                1,
                0,
              ],
            },
          },

          excellentQualityCalls: {
            $sum: {
              $cond: [
                { $eq: ["$quality.connectionQuality", "excellent"] },
                1,
                0,
              ],
            },
          },
          goodQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "good"] }, 1, 0],
            },
          },
          fairQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "fair"] }, 1, 0],
            },
          },
          poorQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "poor"] }, 1, 0],
            },
          },

          latencyTotal: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averageLatency", 0] }, 0] },
                "$quality.averageLatency",
                0,
              ],
            },
          },
          latencyCount: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averageLatency", 0] }, 0] },
                1,
                0,
              ],
            },
          },

          packetLossTotal: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averagePacketLoss", 0] }, 0] },
                "$quality.averagePacketLoss",
                0,
              ],
            },
          },
          packetLossCount: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averagePacketLoss", 0] }, 0] },
                1,
                0,
              ],
            },
          },
        },
      },
      {
        $addFields: {
          finalCalls: {
            $add: [
              "$completedCalls",
              "$missedCalls",
              "$rejectedCalls",
              "$cancelledCalls",
              "$connectionFailedCalls",
            ],
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalCalls: 1,
          initiatedCalls: 1,
          ringingCalls: 1,
          acceptedCalls: 1,
          completedCalls: 1,
          missedCalls: 1,
          rejectedCalls: 1,
          cancelledCalls: 1,
          audioCalls: 1,
          videoCalls: 1,
          totalDuration: 1,
          connectionFailedCalls: 1,

          totalConnectionAttempts: 1,
          totalDisconnections: 1,
          totalReconnections: 1,
          totalQualityIssues: 1,
          callsWithQualityIssues: 1,

          excellentQualityCalls: 1,
          goodQualityCalls: 1,
          fairQualityCalls: 1,
          poorQualityCalls: 1,

          averageLatency: {
            $cond: [
              { $gt: ["$latencyCount", 0] },
              { $round: [{ $divide: ["$latencyTotal", "$latencyCount"] }, 2] },
              0,
            ],
          },

          averagePacketLoss: {
            $cond: [
              { $gt: ["$packetLossCount", 0] },
              {
                $round: [
                  { $divide: ["$packetLossTotal", "$packetLossCount"] },
                  2,
                ],
              },
              0,
            ],
          },

          averageCallDuration: {
            $cond: [
              { $gt: ["$completedCalls", 0] },
              {
                $round: [{ $divide: ["$totalDuration", "$completedCalls"] }, 2],
              },
              0,
            ],
          },

          completionRate: {
            $cond: [
              { $gt: ["$finalCalls", 0] },
              {
                $round: [
                  {
                    $multiply: [
                      { $divide: ["$completedCalls", "$finalCalls"] },
                      100,
                    ],
                  },
                  2,
                ],
              },
              0,
            ],
          },

          missedCallRate: {
            $cond: [
              { $gt: ["$finalCalls", 0] },
              {
                $round: [
                  {
                    $multiply: [
                      { $divide: ["$missedCalls", "$finalCalls"] },
                      100,
                    ],
                  },
                  2,
                ],
              },
              0,
            ],
          },

          rejectionRate: {
            $cond: [
              { $gt: ["$finalCalls", 0] },
              {
                $round: [
                  {
                    $multiply: [
                      { $divide: ["$rejectedCalls", "$finalCalls"] },
                      100,
                    ],
                  },
                  2,
                ],
              },
              0,
            ],
          },
        },
      },
    ]);

    const qualityIssueBreakdown = await CallSession.aggregate([
      { $match: statsFilter },
      { $unwind: "$quality.qualityIssues" },
      {
        $group: {
          _id: "$quality.qualityIssues.issueType",
          count: { $sum: 1 },
        },
      },
      {
        $sort: { count: -1 },
      },
      {
        $project: {
          _id: 0,
          issueType: "$_id",
          count: 1,
        },
      },
    ]);

    const qualityTrends = await CallSession.aggregate([
      { $match: statsFilter },
      {
        $group: {
          _id: {
            $dateTrunc: {
              date: "$createdAt",
              unit: period === "daily" ? "day" : "week",
              timezone: "UTC",
            },
          },
          totalCalls: { $sum: 1 },

          totalDisconnections: {
            $sum: { $ifNull: ["$quality.disconnections", 0] },
          },
          totalReconnections: {
            $sum: { $ifNull: ["$quality.reconnections", 0] },
          },

          totalQualityIssues: {
            $sum: {
              $size: { $ifNull: ["$quality.qualityIssues", []] },
            },
          },

          latencyTotal: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averageLatency", 0] }, 0] },
                "$quality.averageLatency",
                0,
              ],
            },
          },
          latencyCount: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averageLatency", 0] }, 0] },
                1,
                0,
              ],
            },
          },

          packetLossTotal: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averagePacketLoss", 0] }, 0] },
                "$quality.averagePacketLoss",
                0,
              ],
            },
          },
          packetLossCount: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$quality.averagePacketLoss", 0] }, 0] },
                1,
                0,
              ],
            },
          },

          excellentQualityCalls: {
            $sum: {
              $cond: [
                { $eq: ["$quality.connectionQuality", "excellent"] },
                1,
                0,
              ],
            },
          },
          goodQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "good"] }, 1, 0],
            },
          },
          fairQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "fair"] }, 1, 0],
            },
          },
          poorQualityCalls: {
            $sum: {
              $cond: [{ $eq: ["$quality.connectionQuality", "poor"] }, 1, 0],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          date: "$_id",
          totalCalls: 1,
          totalDisconnections: 1,
          totalReconnections: 1,
          totalQualityIssues: 1,
          excellentQualityCalls: 1,
          goodQualityCalls: 1,
          fairQualityCalls: 1,
          poorQualityCalls: 1,

          averageLatency: {
            $cond: [
              { $gt: ["$latencyCount", 0] },
              {
                $round: [{ $divide: ["$latencyTotal", "$latencyCount"] }, 2],
              },
              0,
            ],
          },

          averagePacketLoss: {
            $cond: [
              { $gt: ["$packetLossCount", 0] },
              {
                $round: [
                  { $divide: ["$packetLossTotal", "$packetLossCount"] },
                  2,
                ],
              },
              0,
            ],
          },
        },
      },
      { $sort: { date: 1 } },
    ]);

    const defaultStats = {
      totalCalls: 0,
      initiatedCalls: 0,
      ringingCalls: 0,
      acceptedCalls: 0,
      completedCalls: 0,
      missedCalls: 0,
      rejectedCalls: 0,
      cancelledCalls: 0,
      audioCalls: 0,
      videoCalls: 0,
      totalDuration: 0,
      connectionFailedCalls: 0,
      averageCallDuration: 0,
      completionRate: 0,
      missedCallRate: 0,
      rejectionRate: 0,

      totalConnectionAttempts: 0,
      totalDisconnections: 0,
      totalReconnections: 0,
      totalQualityIssues: 0,
      callsWithQualityIssues: 0,
      excellentQualityCalls: 0,
      goodQualityCalls: 0,
      fairQualityCalls: 0,
      poorQualityCalls: 0,
      averageLatency: 0,
      averagePacketLoss: 0,
    };

    return res.status(200).json({
      success: true,
      stats: {
        ...(stats[0] || defaultStats),
        qualityIssueBreakdown,
        qualityTrends,
      },
    });
  } catch (error) {
    console.error("Get call session stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve call statistics.",
    });
  }
};

export const reportCallQuality = async (req, res) => {
  try {
    const { callId } = req.params;

    const {
      event,
      connectionQuality,
      averageLatency,
      averagePacketLoss,
      issueType,
      description,
    } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call ID.",
      });
    }

    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can report call quality.",
      });
    }

    const allowedEvents = [
      "connection-attempt",
      "disconnected",
      "reconnected",
      "connection-failed",
      "metrics",
      "issue",
    ];

    if (!allowedEvents.includes(event)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call quality event.",
      });
    }

    const allowedQualities = ["excellent", "good", "fair", "poor", "unknown"];

    if (
      connectionQuality !== undefined &&
      !allowedQualities.includes(connectionQuality)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid connection quality value.",
      });
    }

    if (
      averageLatency !== undefined &&
      (!Number.isFinite(averageLatency) || averageLatency < 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "Average latency must be a non-negative number.",
      });
    }

    if (
      averagePacketLoss !== undefined &&
      (!Number.isFinite(averagePacketLoss) ||
        averagePacketLoss < 0 ||
        averagePacketLoss > 100)
    ) {
      return res.status(400).json({
        success: false,
        message: "Average packet loss must be between 0 and 100.",
      });
    }

    // Metrics events must contain at least one meaningful measurement.
    if (
      event === "metrics" &&
      connectionQuality === undefined &&
      averageLatency === undefined &&
      averagePacketLoss === undefined
    ) {
      return res.status(400).json({
        success: false,
        message:
          "A metrics event must include connection quality, average latency, or average packet loss.",
      });
    }

    // An unknown quality value alone is not a meaningful metric.
    if (
      event === "metrics" &&
      connectionQuality === "unknown" &&
      averageLatency === undefined &&
      averagePacketLoss === undefined
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a measurable connection quality, latency, or packet loss value.",
      });
    }

    const allowedIssueTypes = [
      "network-disconnected",
      "network-reconnected",
      "high-latency",
      "high-packet-loss",
      "poor-audio",
      "poor-video",
      "connection-failed",
    ];

    if (event === "issue" && !allowedIssueTypes.includes(issueType)) {
      return res.status(400).json({
        success: false,
        message: "A valid quality issue type is required.",
      });
    }

    if (
      description !== undefined &&
      (typeof description !== "string" || description.length > 500)
    ) {
      return res.status(400).json({
        success: false,
        message: "Description must be a string of at most 500 characters.",
      });
    }

    const callSession = await CallSession.findOne({
      _id: callId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    });

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    if (!["ringing", "accepted"].includes(callSession.status)) {
      return res.status(400).json({
        success: false,
        message:
          "Call quality can only be reported while a call is ringing or accepted.",
      });
    }

    if (!callSession.quality) {
      callSession.quality = {};
    }

    if (event === "connection-attempt") {
      callSession.quality.connectionAttempts =
        (callSession.quality.connectionAttempts || 0) + 1;
    }

    let recordedIssueType = null;

    if (event === "disconnected") {
      callSession.quality.disconnections =
        (callSession.quality.disconnections || 0) + 1;

      recordedIssueType = "network-disconnected";
    }

    if (event === "reconnected") {
      callSession.quality.reconnections =
        (callSession.quality.reconnections || 0) + 1;

      recordedIssueType = "network-reconnected";
    }

    // This records a temporary connection failure.
    // Permanent termination uses reportCallConnectionFailure.
    if (event === "connection-failed") {
      recordedIssueType = "connection-failed";
    }

    if (event === "issue") {
      recordedIssueType = issueType;
    }

    if (connectionQuality !== undefined) {
      callSession.quality.connectionQuality = connectionQuality;
    }

    if (averageLatency !== undefined) {
      callSession.quality.averageLatency = averageLatency;
    }

    if (averagePacketLoss !== undefined) {
      callSession.quality.averagePacketLoss = averagePacketLoss;
    }

    if (recordedIssueType) {
      callSession.quality.qualityIssues.push({
        issueType: recordedIssueType,
        description: description || "",
        reportedBy: req.user._id,
        occurredAt: new Date(),
      });
    }

    await callSession.save();

    return res.status(200).json({
      success: true,
      message: "Call quality report recorded successfully.",
      quality: callSession.quality,
    });
  } catch (error) {
    console.error("Report call quality error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to record call quality report.",
    });
  }
};

export const reportCallConnectionFailure = async (req, res) => {
  try {
    const { callId } = req.params;
    const { description = "" } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(callId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid call ID.",
      });
    }

    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can report call failure.",
      });
    }

    if (typeof description !== "string" || description.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Description must be a string of at most 500 characters.",
      });
    }

    const callSession = await CallSession.findOne({
      _id: callId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    });

    if (!callSession) {
      return res.status(404).json({
        success: false,
        message: "Call session not found.",
      });
    }

    if (!["ringing", "accepted"].includes(callSession.status)) {
      return res.status(400).json({
        success: false,
        message: "Only ringing or accepted calls can be marked as failed.",
      });
    }

    const endedAt = new Date();

    const duration = callSession.answeredAt
      ? Math.max(
          0,
          Math.floor(
            (endedAt.getTime() - callSession.answeredAt.getTime()) / 1000,
          ),
        )
      : 0;

    // Atomically terminate the call only if its status has not changed.
    const updatedCall = await CallSession.findOneAndUpdate(
      {
        _id: callSession._id,
        status: callSession.status,
        $or: [{ patient: req.user._id }, { doctor: req.user._id }],
      },
      {
        $set: {
          status: "ended",
          endedAt,
          endedBy: req.user._id,
          endReason: "connection-failed",
          duration,
        },
        $push: {
          "quality.qualityIssues": {
            issueType: "connection-failed",
            description: description.trim(),
            reportedBy: req.user._id,
            occurredAt: endedAt,
          },
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!updatedCall) {
      return res.status(409).json({
        success: false,
        message: "The call status has changed. Refresh the call session.",
      });
    }

    const populatedCall = await CallSession.findById(updatedCall._id)
      .populate("patient", "name role")
      .populate("doctor", "name role")
      .populate("initiatedBy", "name role")
      .populate("endedBy", "name role")
      .populate("appointment");

    const io = req.app.get("io");

    if (io) {
      const callRoom = `call:${updatedCall._id.toString()}`;
      const patientRoom = `user:${updatedCall.patient.toString()}`;
      const doctorRoom = `user:${updatedCall.doctor.toString()}`;

      // Notify both participants without duplicate delivery.
      io.to(callRoom)
        .to(patientRoom)
        .to(doctorRoom)
        .emit("call:ended", populatedCall);

      // Remove every connected socket from the terminated call room.
      io.in(callRoom).socketsLeave(callRoom);
    }

    return res.status(200).json({
      success: true,
      message: "Call marked as failed due to connection problems.",
      callSession: populatedCall,
    });
  } catch (error) {
    console.error("Report call connection failure error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to record call connection failure.",
    });
  }
};

export const getIceServerConfiguration = async (req, res) => {
  try {
    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can access call configuration.",
      });
    }

    const meteredDomain = process.env.METERED_DOMAIN?.trim();
    const meteredApiKey = process.env.METERED_API_KEY?.trim();

    if (!meteredDomain || !meteredApiKey) {
      return res.status(503).json({
        success: false,
        message: "Metered TURN configuration is missing.",
      });
    }

    let normalizedDomain;

    try {
      normalizedDomain = new URL(meteredDomain);

      if (
        normalizedDomain.protocol !== "https:" ||
        normalizedDomain.hostname !== normalizedDomain.hostname.toLowerCase() ||
        !normalizedDomain.hostname.endsWith(".metered.live") ||
        normalizedDomain.username ||
        normalizedDomain.password ||
        normalizedDomain.port ||
        normalizedDomain.search ||
        normalizedDomain.hash
      ) {
        throw new Error("Invalid Metered domain.");
      }
    } catch {
      return res.status(500).json({
        success: false,
        message: "Metered domain configuration is invalid.",
      });
    }

    const apiUrl = new URL("/api/v1/turn/credentials", normalizedDomain.origin);

    apiUrl.searchParams.set("apiKey", meteredApiKey);

    const controller = new AbortController();

    const timeout = setTimeout(() => controller.abort(), 10000);

    let meteredResponse;

    try {
      meteredResponse = await fetch(apiUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!meteredResponse.ok) {
      console.error(
        "Metered TURN API returned status:",
        meteredResponse.status,
      );

      return res.status(502).json({
        success: false,
        message: "Unable to retrieve TURN configuration from Metered.",
      });
    }

    const iceServers = await meteredResponse.json();

    if (
      !Array.isArray(iceServers) ||
      iceServers.length === 0 ||
      !iceServers.every(
        (server) =>
          server &&
          typeof server === "object" &&
          !Array.isArray(server) &&
          (typeof server.urls === "string" ||
            (Array.isArray(server.urls) &&
              server.urls.length > 0 &&
              server.urls.every((url) => typeof url === "string"))) &&
          (!server.username || typeof server.username === "string") &&
          (!server.credential || typeof server.credential === "string"),
      )
    ) {
      return res.status(502).json({
        success: false,
        message: "Metered returned an invalid ICE server configuration.",
      });
    }

    const turnConfigured = iceServers.some((server) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];

      return urls.some((url) => /^turns?:/i.test(url));
    });

    if (!turnConfigured) {
      return res.status(502).json({
        success: false,
        message: "Metered did not return any TURN relay servers.",
      });
    }

    return res.status(200).json({
      success: true,
      iceServers,
      turnConfigured: true,
      provider: "metered",
      message: "Metered ICE server configuration retrieved successfully.",
    });
  } catch (error) {
    console.error("Get ICE server configuration error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve ICE server configuration.",
    });
  }
};
