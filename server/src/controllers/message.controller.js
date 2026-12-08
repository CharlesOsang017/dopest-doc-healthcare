import mongoose from "mongoose";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";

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

    const message = await Message.create({
      conversation: conversation._id,
      sender: req.user._id,
      receiver: receiverId,
      content: content.trim(),
    });

    conversation.lastMessage = content.trim();
    conversation.lastMessageAt = new Date();

    await conversation.save();

    return res.status(201).json({
      success: true,
      message: "Message sent successfully.",
      data: message,
    });
  } catch (error) {
    console.error("Send message error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to send message.",
    });
  }
};
