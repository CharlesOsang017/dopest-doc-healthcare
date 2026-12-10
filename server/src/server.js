import dotenv from "dotenv";
import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import connectToDB from "./config/db.js";
import { socketAuth } from "./middleware/socketAuth.middleware.js";
import Conversation from "./models/conversation.model.js";
import Message from "./models/message.model.js";

dotenv.config();

const port = process.env.PORT || 8000;

// Create the HTTP server.
const httpServer = createServer(app);

// Initialize Socket.IO.
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "*",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Make Socket.IO accessible throughout the application.
app.set("io", io);

// Authenticate every Socket.IO connection.
io.use(socketAuth);

io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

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

      // Verify conversation membership.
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

      // Determine receiver from the conversation.
      const receiver =
        conversation.patient.toString() === socket.user._id.toString()
          ? conversation.doctor
          : conversation.patient;

      // Save the message.
      const message = await Message.create({
        conversation: conversation._id,
        sender: socket.user._id,
        receiver,
        content: content.trim(),
      });

      // Update conversation's latest message information.
      conversation.lastMessage = content.trim();
      conversation.lastMessageAt = message.createdAt;

      await conversation.save();

      // Retrieve populated message details.
      const populatedMessage = await Message.findById(message._id)
        .populate("sender", "name role")
        .populate("receiver", "name role");

      // Broadcast message to conversation participants.
      io.to(conversationId).emit("message:new", populatedMessage);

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

      // Verify conversation membership.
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

      // Update only unread messages addressed to the current user.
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

      // Notify participants about the read receipt.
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

// Start the server.
const startServer = async () => {
  try {
    await connectToDB();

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
