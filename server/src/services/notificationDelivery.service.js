import NotificationDelivery from "../models/notificationDelivery.model.js";
import { sendEmail } from "./email.service.js";
import { sendSms } from "./sms.service.js";

const getProvider = (channel) => {
  if (channel === "email") return "brevo";
  if (channel === "sms") return "africas-talking";

  throw new Error("Unsupported notification delivery channel.");
};

const saveDelivery = async (deliveryId, updates) => {
  try {
    await NotificationDelivery.findByIdAndUpdate(deliveryId, updates, {
      new: true,
    });
  } catch (error) {
    console.error("Notification delivery tracking error:", error.message);
  }
};

export const deliverNotification = async ({
  recipient = null,
  recipientEmail = null,
  recipientPhone = null,
  channel,
  event,
  subject = null,
  message,
  html = null,
}) => {
  let delivery;

  try {
    if (!["email", "sms"].includes(channel)) {
      throw new Error("Channel must be email or sms.");
    }

    if (!event || typeof event !== "string") {
      throw new Error("A notification event is required.");
    }

    if (!message || typeof message !== "string") {
      throw new Error("A notification message is required.");
    }

    if (channel === "email" && !recipientEmail) {
      throw new Error("An email recipient is required.");
    }

    if (channel === "sms" && !recipientPhone) {
      throw new Error("A phone number is required.");
    }

    delivery = await NotificationDelivery.create({
      recipient,
      recipientEmail,
      recipientPhone,
      channel,
      event,
      subject,
      message,
      provider: getProvider(channel),
      status: "pending",
      attempts: 1,
    });

    let providerResponse;

    if (channel === "email") {
      providerResponse = await sendEmail({
        to: recipientEmail,
        subject,
        text: message,
        html: html || undefined,
      });
    } else {
      console.log("Registration SMS diagnostic:", {
        event,
        phoneLength: recipientPhone?.length,
        phonePrefix: recipientPhone?.slice(0, 4),
        messageLength: message?.length,
        hasUnicode: /[^\x00-\x7F]/.test(message || ""),
      });
      providerResponse = await sendSms(recipientPhone, message);
    }

    const providerMessageId =
      channel === "email"
        ? providerResponse?.messageId || null
        : providerResponse?.SMSMessageData?.Recipients?.[0]?.messageId || null;

    await saveDelivery(delivery._id, {
      status: "sent",
      providerMessageId,
      providerResponse,
      sentAt: new Date(),
      errorMessage: null,
    });

    return {
      success: true,
      deliveryId: delivery._id,
      providerResponse,
    };
  } catch (error) {
    console.error("Notification delivery failed:", {
      channel,
      event,
      message: error.message,
    });

    if (delivery) {
      await saveDelivery(delivery._id, {
        status: "failed",
        errorMessage: error.message,
      });
    }

    return {
      success: false,
      deliveryId: delivery?._id || null,
      error: error.message,
    };
  }
};
