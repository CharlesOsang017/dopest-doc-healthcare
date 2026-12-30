import "dotenv/config";
import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import connectToDB from "./config/db.js";
import { socketAuth } from "./middleware/socketAuth.middleware.js";

import Conversation from "./models/conversation.model.js";
import Message from "./models/message.model.js";
import Notification from "./models/notification.model.js";
import CallSession from "./models/callSession.model.js";
import PharmacyOrder from "./models/pharmacyOrder.model.js";

import expireInsurancePolicies from "./services/insurancePolicyExpiration.service.js";
import { recoverPendingPharmacyMpesaCallbacks } from "./controllers/pharmacyPayment.controller.js";

const port = process.env.PORT || 8000;

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "*",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

app.set("io", io);

io.use(socketAuth);

const isValidCallId = (callId) =>
  typeof callId === "string" && /^[0-9a-fA-F]{24}$/.test(callId);

const isValidOrderId = (orderId) =>
  typeof orderId === "string" && /^[0-9a-fA-F]{24}$/.test(orderId);

const getCallRoom = (callId) => `call:${callId}`;

const getDeliveryRoom = (orderId) => `delivery:${orderId}`;

const normalizeDescription = (description, expectedType) => {
  if (
    !description ||
    typeof description !== "object" ||
    Array.isArray(description) ||
    description.type !== expectedType ||
    typeof description.sdp !== "string" ||
    !description.sdp.trim() ||
    description.sdp.length > 100000
  ) {
    return null;
  }

  return {
    type: expectedType,
    sdp: description.sdp,
  };
};

const normalizeIceCandidate = (candidate) => {
  if (
    !candidate ||
    typeof candidate !== "object" ||
    Array.isArray(candidate) ||
    typeof candidate.candidate !== "string" ||
    candidate.candidate.length > 10000
  ) {
    return null;
  }

  if (
    candidate.sdpMid !== undefined &&
    candidate.sdpMid !== null &&
    (typeof candidate.sdpMid !== "string" || candidate.sdpMid.length > 256)
  ) {
    return null;
  }

  if (
    candidate.sdpMLineIndex !== undefined &&
    candidate.sdpMLineIndex !== null &&
    (!Number.isInteger(candidate.sdpMLineIndex) || candidate.sdpMLineIndex < 0)
  ) {
    return null;
  }

  if (
    candidate.usernameFragment !== undefined &&
    candidate.usernameFragment !== null &&
    (typeof candidate.usernameFragment !== "string" ||
      candidate.usernameFragment.length > 256)
  ) {
    return null;
  }

  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    ...(candidate.usernameFragment !== undefined
      ? { usernameFragment: candidate.usernameFragment }
      : {}),
  };
};

// Relay WebRTC signalling only between authenticated participants
// who have joined the same accepted call room.
const relayCallSignal = async (
  socket,
  data,
  callback,
  eventName,
  fieldName,
  normalizePayload,
) => {
  try {
    const { callId } = data || {};

    if (!isValidCallId(callId)) {
      return callback?.({
        success: false,
        message: "Invalid call session ID.",
      });
    }

    const room = getCallRoom(callId);

    if (!socket.rooms.has(room)) {
      return callback?.({
        success: false,
        message: "Join the call before exchanging signalling data.",
      });
    }

    const callSession = await CallSession.findOne({
      _id: callId,
      status: "accepted",
      $or: [{ patient: socket.user._id }, { doctor: socket.user._id }],
    }).select("_id patient doctor");

    if (!callSession) {
      return callback?.({
        success: false,
        message: "Call not found, not accepted, or access denied.",
      });
    }

    const signalPayload = normalizePayload(data?.[fieldName]);

    if (!signalPayload) {
      return callback?.({
        success: false,
        message: `Invalid ${fieldName} payload.`,
      });
    }

    const fromUserId = socket.user._id.toString();

    socket.to(room).emit(eventName, {
      callId,
      fromUserId,
      [fieldName]: signalPayload,
    });

    return callback?.({
      success: true,
      message: `${eventName} relayed successfully.`,
    });
  } catch (error) {
    console.error(`${eventName} signalling error:`, error);

    return callback?.({
      success: false,
      message: "Unable to relay call signalling data.",
    });
  }
};

io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Join the authenticated user's private room.
  const userRoom = `user:${socket.user._id.toString()}`;
  socket.join(userRoom);

  // ==========================================
  // DELIVERY TRACKING SOCKET EVENTS
  // ==========================================

  // Join an authorized pharmacy delivery tracking room.
  socket.on("delivery:join", async (data, callback) => {
    try {
      const { orderId } = data || {};

      if (!isValidOrderId(orderId)) {
        return callback?.({
          success: false,
          message: "Invalid pharmacy order ID.",
        });
      }

      if (!["patient", "courier"].includes(socket.user.role)) {
        return callback?.({
          success: false,
          message: "Only patients and couriers can join delivery tracking.",
        });
      }

      const accessFilter = {
        _id: orderId,
        fulfillmentMethod: "delivery",
        ...(socket.user.role === "patient"
          ? { patient: socket.user._id }
          : { assignedCourier: socket.user._id }),
      };

      const order = await PharmacyOrder.findOne(accessFilter)
        .select("_id orderNumber status patient assignedCourier")
        .lean();

      if (!order) {
        return callback?.({
          success: false,
          message: "Delivery not found or tracking access denied.",
        });
      }

      const room = getDeliveryRoom(order._id.toString());

      socket.join(room);

      return callback?.({
        success: true,
        message: "Successfully joined delivery tracking.",
        orderId: order._id,
        orderNumber: order.orderNumber,
        room,
      });
    } catch (error) {
      console.error("Delivery tracking room join error:", error);

      return callback?.({
        success: false,
        message: "Unable to join delivery tracking.",
      });
    }
  });

  // Leave a delivery tracking room.
  socket.on("delivery:leave", (data, callback) => {
    try {
      const { orderId } = data || {};

      if (!isValidOrderId(orderId)) {
        return callback?.({
          success: false,
          message: "Invalid pharmacy order ID.",
        });
      }

      const room = getDeliveryRoom(orderId);

      if (!socket.rooms.has(room)) {
        return callback?.({
          success: false,
          message: "You have not joined this delivery tracking room.",
        });
      }

      socket.leave(room);

      return callback?.({
        success: true,
        message: "Successfully left delivery tracking.",
        orderId,
      });
    } catch (error) {
      console.error("Delivery tracking room leave error:", error);

      return callback?.({
        success: false,
        message: "Unable to leave delivery tracking.",
      });
    }
  });

  // ==========================================
  // CONVERSATION AND CHAT EVENTS
  // ==========================================

  // Join an authorized conversation room.
  socket.on("conversation:join", async (conversationId, callback) => {
    try {
      if (!conversationId || !/^[0-9a-fA-F]{24}$/.test(conversationId)) {
        return callback?.({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        $or: [{ patient: socket.user._id }, { doctor: socket.user._id }],
      });

      if (!conversation) {
        return callback?.({
          success: false,
          message: "Conversation not found or access denied.",
        });
      }

      socket.join(conversationId);

      return callback?.({
        success: true,
        message: "Successfully joined conversation.",
        conversationId,
      });
    } catch (error) {
      console.error("Conversation room error:", error);

      return callback?.({
        success: false,
        message: "Unable to join conversation.",
      });
    }
  });

  // Send a real-time message.
  socket.on("message:send", async (data, callback) => {
    try {
      const { conversationId, content } = data || {};

      if (!conversationId || !/^[0-9a-fA-F]{24}$/.test(conversationId)) {
        return callback?.({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      if (
        typeof content !== "string" ||
        !content.trim() ||
        content.trim().length > 2000
      ) {
        return callback?.({
          success: false,
          message: "Message must contain between 1 and 2000 characters.",
        });
      }

      if (!socket.rooms.has(conversationId)) {
        return callback?.({
          success: false,
          message: "Join the conversation before sending messages.",
        });
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        $or: [{ patient: socket.user._id }, { doctor: socket.user._id }],
      });

      if (!conversation) {
        return callback?.({
          success: false,
          message: "Conversation not found or access denied.",
        });
      }

      const receiver =
        conversation.patient.toString() === socket.user._id.toString()
          ? conversation.doctor
          : conversation.patient;

      const message = await Message.create({
        conversation: conversation._id,
        sender: socket.user._id,
        receiver,
        content: content.trim(),
      });

      conversation.lastMessage = content.trim();
      conversation.lastMessageAt = message.createdAt;

      await conversation.save();

      const populatedMessage = await Message.findById(message._id)
        .populate("sender", "name role")
        .populate("receiver", "name role");

      io.to(conversationId).emit("message:new", populatedMessage);

      try {
        const notification = await Notification.create({
          recipient: receiver,
          sender: socket.user._id,
          type: "new-message",
          title: "New message",
          message: "You have received a new message.",
          relatedConversation: conversation._id,
          relatedMessage: message._id,
        });

        io.to(`user:${receiver.toString()}`).emit("notification:new-message", {
          notificationId: notification._id,
          type: notification.type,
          title: notification.title,
          conversationId,
          messageId: message._id,
          sender: populatedMessage.sender,
          createdAt: notification.createdAt,
        });
      } catch (notificationError) {
        console.error("Notification creation error:", notificationError);
      }

      return callback?.({
        success: true,
        message: "Message sent successfully.",
        data: populatedMessage,
      });
    } catch (error) {
      console.error("Socket message sending error:", error);

      return callback?.({
        success: false,
        message: "Unable to send message.",
      });
    }
  });

  // Mark incoming messages as read.
  socket.on("messages:read", async (conversationId, callback) => {
    try {
      if (!conversationId || !/^[0-9a-fA-F]{24}$/.test(conversationId)) {
        return callback?.({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      if (!socket.rooms.has(conversationId)) {
        return callback?.({
          success: false,
          message: "Join the conversation before marking messages as read.",
        });
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        $or: [{ patient: socket.user._id }, { doctor: socket.user._id }],
      });

      if (!conversation) {
        return callback?.({
          success: false,
          message: "Conversation not found or access denied.",
        });
      }

      const readAt = new Date();

      const result = await Message.updateMany(
        {
          conversation: conversationId,
          receiver: socket.user._id,
          isRead: false,
        },
        {
          $set: {
            isRead: true,
            readAt,
          },
        },
      );

      const receipt = {
        success: true,
        conversationId,
        readerId: socket.user._id,
        readAt,
        messagesMarkedAsRead: result.modifiedCount,
      };

      io.to(conversationId).emit("messages:read", receipt);

      return callback?.(receipt);
    } catch (error) {
      console.error("Socket read receipt error:", error);

      return callback?.({
        success: false,
        message: "Unable to mark messages as read.",
      });
    }
  });

  // ==========================================
  // WEBRTC CALL EVENTS
  // ==========================================

  // Join an accepted call room.
  socket.on("call:join", async (data, callback) => {
    try {
      const { callId } = data || {};

      if (!isValidCallId(callId)) {
        return callback?.({
          success: false,
          message: "Invalid call session ID.",
        });
      }

      const callSession = await CallSession.findOne({
        _id: callId,
        status: "accepted",
        $or: [{ patient: socket.user._id }, { doctor: socket.user._id }],
      }).select("_id patient doctor");

      if (!callSession) {
        return callback?.({
          success: false,
          message: "Accepted call not found or access denied.",
        });
      }

      const room = getCallRoom(callId);
      const alreadyJoined = socket.rooms.has(room);

      const peerUserId =
        callSession.patient.toString() === socket.user._id.toString()
          ? callSession.doctor.toString()
          : callSession.patient.toString();

      socket.join(room);

      if (!alreadyJoined) {
        socket.to(room).emit("call:participant-joined", {
          callId,
          userId: socket.user._id.toString(),
        });
      }

      return callback?.({
        success: true,
        message: "Successfully joined the call.",
        callId,
        room,
        userId: socket.user._id.toString(),
        peerUserId,
      });
    } catch (error) {
      console.error("Call room join error:", error);

      return callback?.({
        success: false,
        message: "Unable to join call.",
      });
    }
  });

  // Relay WebRTC SDP offer.
  socket.on("call:offer", async (data, callback) => {
    return relayCallSignal(
      socket,
      data,
      callback,
      "call:offer",
      "offer",
      (offer) => normalizeDescription(offer, "offer"),
    );
  });

  // Relay WebRTC SDP answer.
  socket.on("call:answer", async (data, callback) => {
    return relayCallSignal(
      socket,
      data,
      callback,
      "call:answer",
      "answer",
      (answer) => normalizeDescription(answer, "answer"),
    );
  });

  // Relay WebRTC ICE candidates.
  socket.on("call:ice-candidate", async (data, callback) => {
    return relayCallSignal(
      socket,
      data,
      callback,
      "call:ice-candidate",
      "candidate",
      normalizeIceCandidate,
    );
  });

  // Leave a call room.
  socket.on("call:leave", (data, callback) => {
    try {
      const { callId } = data || {};

      if (!isValidCallId(callId)) {
        return callback?.({
          success: false,
          message: "Invalid call session ID.",
        });
      }

      const room = getCallRoom(callId);

      if (!socket.rooms.has(room)) {
        return callback?.({
          success: false,
          message: "You have not joined this call.",
        });
      }

      socket.leave(room);

      socket.to(room).emit("call:participant-left", {
        callId,
        userId: socket.user._id.toString(),
      });

      return callback?.({
        success: true,
        message: "Successfully left the call.",
        callId,
      });
    } catch (error) {
      console.error("Call room leave error:", error);

      return callback?.({
        success: false,
        message: "Unable to leave call.",
      });
    }
  });

  socket.on("disconnect", () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

// Automatically mark unanswered calls as missed.
const checkMissedCalls = async () => {
  try {
    const timeout = Number(process.env.CALL_RING_TIMEOUT_MS) || 30000;
    const cutoff = new Date(Date.now() - timeout);

    const expiredCalls = await CallSession.find({
      status: "ringing",
      startedAt: { $lte: cutoff },
    }).select("_id");

    for (const expiredCall of expiredCalls) {
      const missedCall = await CallSession.findOneAndUpdate(
        {
          _id: expiredCall._id,
          status: "ringing",
        },
        {
          $set: {
            status: "missed",
            endedAt: new Date(),
            endReason: "missed",
          },
        },
        { new: true },
      )
        .populate("patient", "name role")
        .populate("doctor", "name role")
        .populate("initiatedBy", "name role")
        .populate("appointment");

      if (!missedCall) continue;

      const receiverId =
        missedCall.patient._id.toString() ===
        missedCall.initiatedBy._id.toString()
          ? missedCall.doctor._id
          : missedCall.patient._id;

      try {
        const notification = await Notification.create({
          recipient: receiverId,
          sender: missedCall.initiatedBy._id,
          type: "missed-call",
          title: "Missed call",
          message: `You missed an ${missedCall.callType} call.`,
          relatedCall: missedCall._id,
        });

        io.to(`user:${receiverId.toString()}`).emit(
          "notification:missed-call",
          {
            notificationId: notification._id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            callId: missedCall._id,
            callType: missedCall.callType,
            sender: missedCall.initiatedBy,
            createdAt: notification.createdAt,
          },
        );
      } catch (notificationError) {
        console.error(
          "Automatic missed-call notification error:",
          notificationError,
        );
      }

      io.to(`user:${missedCall.initiatedBy._id.toString()}`).emit(
        "call:missed",
        missedCall,
      );

      console.log(`Call marked as missed: ${missedCall._id}`);
    }
  } catch (error) {
    console.error("Automatic missed-call checker error:", error);
  }
};

// ==========================================
// SERVER STARTUP
// ==========================================

const startServer = async () => {
  try {
    await connectToDB();

    // Recover stored M-Pesa callbacks immediately on startup.
    await recoverPendingPharmacyMpesaCallbacks();

    await checkMissedCalls();
    await expireInsurancePolicies(io);

    // Periodic background recovery of pending M-Pesa callbacks.
    setInterval(recoverPendingPharmacyMpesaCallbacks, 30 * 1000);

    setInterval(checkMissedCalls, 5000);
    setInterval(() => expireInsurancePolicies(io), 60 * 60 * 1000);

    httpServer.listen(port, () => {
      console.log(`The server is running on port ${port}`);
      console.log("Socket.IO server is ready.");
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
};

startServer();
