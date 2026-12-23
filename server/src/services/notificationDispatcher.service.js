import User from "../models/user.model.js";
import { deliverNotification } from "./notificationDelivery.service.js";

export const notifyUser = async ({
  userId,
  event,
  subject,
  message,
  smsMessage = null,
  html = null,
  channels = ["email", "sms"],
}) => {
  try {
    if (!userId) {
      throw new Error("A recipient user ID is required.");
    }

    const user = await User.findById(userId).select("name email phone");

    if (!user) {
      throw new Error("Notification recipient was not found.");
    }

    const results = [];

    if (channels.includes("email") && user.email) {
      results.push(
        deliverNotification({
          recipient: user._id,
          recipientEmail: user.email,
          channel: "email",
          event,
          subject,
          message,
          html,
        }),
      );
    }

    if (channels.includes("sms") && user.phone && user.phone.trim()) {
      results.push(
        deliverNotification({
          recipient: user._id,
          recipientPhone: user.phone,
          channel: "sms",
          event,
          message: smsMessage || message,
        }),
      );
    }

    const deliveries = await Promise.all(results);

    return {
      success: true,
      recipient: user._id,
      deliveries,
    };
  } catch (error) {
    console.error("Notification dispatcher error:", {
      userId,
      event,
      message: error.message,
    });

    return {
      success: false,
      error: error.message,
    };
  }
};
