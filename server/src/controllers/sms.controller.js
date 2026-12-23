import { sendSms } from "../services/sms.service.js";

export const testSms = async (req, res) => {
  try {
    const { to, message } = req.body;

    console.log("Standalone SMS diagnostic:", {
      recipientCount: Array.isArray(to) ? to.length : 1,
      messageLength: message?.length,
    });

    const result = await sendSms(to, message);

    return res.status(200).json({
      success: true,
      message: "SMS request processed successfully.",
      result,
    });
  } catch (error) {
    console.error("SMS test error:", {
      message: error.message,
      status: error.status,
    });

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to send SMS.",
    });
  }
};
