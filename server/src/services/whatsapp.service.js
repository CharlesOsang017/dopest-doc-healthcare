import whatsappConfig, { validateWhatsAppConfig } from "../config/whatsapp.js";

export const sendWhatsAppTextMessage = async (to, message) => {
  validateWhatsAppConfig();

  if (!to || typeof to !== "string") {
    throw new Error("A valid recipient phone number is required.");
  }

  if (!message || typeof message !== "string" || !message.trim()) {
    throw new Error("A non-empty WhatsApp message is required.");
  }

  const url = `https://graph.facebook.com/${whatsappConfig.apiVersion}/${whatsappConfig.phoneNumberId}/messages`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${whatsappConfig.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          preview_url: false,
          body: message.trim(),
        },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      const apiMessage =
        data?.error?.message || "WhatsApp message delivery failed.";

      const error = new Error(apiMessage);
      error.status = response.status;
      error.details = data?.error || null;

      throw error;
    }

    return data;
  } catch (error) {
    throw error;
  }
};
