import dotenv from "dotenv";
import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import connectToDB from "./config/db.js";
import { socketAuth } from "./middleware/socketAuth.middleware.js";
import Conversation from "./models/conversation.model.js";
import Message from "./models/message.model.js";
import Notification from "./models/notification.model.js";
import CallSession from "./models/callSession.model.js";
import expireInsurancePolicies from "./services/insurancePolicyExpiration.service.js";

dotenv.config();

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

io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  // Join the authenticated user's private room.
  const userRoom = `user:${socket.user._id.toString()}`;
  socket.join(userRoom);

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

      // Broadcast the message to conversation participants.
      io.to(conversationId).emit("message:new", populatedMessage);

      // Create a persistent notification in MongoDB.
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

      // Create a persistent missed-call notification.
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

      // Notify the caller that the call was missed.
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

const startServer = async () => {
  try {
    await connectToDB();

    await checkMissedCalls();
    await expireInsurancePolicies(io);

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
