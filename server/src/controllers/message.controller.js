import mongoose from "mongoose";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import Notification from "../models/notification.model.js";

export const sendMessage = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { content } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID.",
      });
    }

    if (
      typeof content !== "string" ||
      !content.trim() ||
      content.trim().length > 2000
    ) {
      return res.status(400).json({
        success: false,
        message: "Message content must be between 1 and 2000 characters.",
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    const senderId = req.user._id.toString();

    const receiverId =
      conversation.patient.toString() === senderId
        ? conversation.doctor
        : conversation.patient;

    // Save the message.
    const message = await Message.create({
      conversation: conversation._id,
      sender: req.user._id,
      receiver: receiverId,
      content: content.trim(),
    });

    // Update conversation metadata.
    conversation.lastMessage = content.trim();
    conversation.lastMessageAt = message.createdAt;

    await conversation.save();

    // Populate message details.
    const populatedMessage = await Message.findById(message._id)
      .populate("sender", "name role")
      .populate("receiver", "name role")
      .lean();

    // Emit real-time message to the conversation room.
    const io = req.app.get("io");

    if (io) {
      io.to(conversation._id.toString()).emit("message:new", populatedMessage);
    }

    // Create persistent notification.
    try {
      const notification = await Notification.create({
        recipient: receiverId,
        sender: req.user._id,
        type: "new-message",
        title: "New message",
        message: content.trim().slice(0, 200),
        relatedConversation: conversation._id,
        relatedMessage: message._id,
      });

      // Notify the receiver's private Socket.IO room.
      if (io) {
        io.to(`user:${receiverId.toString()}`).emit(
          "notification:new-message",
          notification,
        );
      }
    } catch (notificationError) {
      console.error("Message notification creation error:", notificationError);
    }

    return res.status(201).json({
      success: true,
      message: "Message sent successfully.",
      data: populatedMessage,
    });
  } catch (error) {
    console.error("Send message error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to send message.",
    });
  }
};

export const getConversationMessages = async (req, res) => {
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
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    // Pagination parameters.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      100,
      Math.max(1, parseInt(req.query.limit, 10) || 30),
    );

    const skip = (page - 1) * limit;

    const [messages, totalMessages] = await Promise.all([
      Message.find({
        conversation: conversation._id,
      })
        .populate("sender", "name role")
        .populate("receiver", "name role")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Message.countDocuments({
        conversation: conversation._id,
      }),
    ]);

    // Return messages in chronological order.
    messages.reverse();

    const totalPages = Math.ceil(totalMessages / limit);

    return res.status(200).json({
      success: true,
      count: messages.length,
      pagination: {
        totalMessages,
        totalPages,
        currentPage: page,
        limit,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
      messages,
    });
  } catch (error) {
    console.error("Get conversation messages error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve conversation messages.",
    });
  }
};

export const markConversationMessagesAsRead = async (req, res) => {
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
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    const readAt = new Date();

    const result = await Message.updateMany(
      {
        conversation: conversation._id,
        receiver: req.user._id,
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt,
        },
      },
    );

    // Identify the other conversation participant.
    const readerId = req.user._id.toString();

    const receiverId =
      conversation.patient.toString() === readerId
        ? conversation.doctor
        : conversation.patient;

    // Broadcast read receipt to the conversation room.
    const io = req.app.get("io");

    if (io && result.modifiedCount > 0) {
      io.to(conversation._id.toString()).emit("messages:read", {
        conversationId: conversation._id.toString(),
        readerId,
        readAt,
        count: result.modifiedCount,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Messages marked as read successfully.",
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Mark messages as read error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to mark messages as read.",
    });
  }
};

export const getUnreadMessageStats = async (req, res) => {
  try {
    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message:
          "Only doctors and patients can access unread message statistics.",
      });
    }

    const unreadCount = await Message.countDocuments({
      receiver: req.user._id,
      isRead: false,
    });

    return res.status(200).json({
      success: true,
      unreadMessages: unreadCount,
    });
  } catch (error) {
    console.error("Get unread message stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve unread message statistics.",
    });
  }
};
