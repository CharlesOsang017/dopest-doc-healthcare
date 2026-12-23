import { sendEmail, verifyEmailConnection } from "../services/email.service.js";

export const testEmailConnection = async (req, res) => {
  try {
    await verifyEmailConnection();

    return res.status(200).json({
      success: true,
      message: "Email SMTP connection verified successfully.",
    });
  } catch (error) {
    console.error("Email connection test error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message || "Email SMTP connection failed.",
    });
  }
};

export const testEmail = async (req, res) => {
  try {
    const { to, subject, text, html } = req.body;

    const result = await sendEmail({
      to,
      subject,
      text,
      html,
    });

    return res.status(200).json({
      success: true,
      message: "Test email sent successfully.",
      result: {
        messageId: result.messageId,
        accepted: result.accepted,
        rejected: result.rejected,
      },
    });
  } catch (error) {
    console.error("Test email error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to send test email.",
    });
  }
};
