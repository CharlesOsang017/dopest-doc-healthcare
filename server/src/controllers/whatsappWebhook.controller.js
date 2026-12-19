import crypto from "crypto";
import whatsappConfig from "../config/whatsapp.js";

export const verifyWhatsAppWebhook = (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    token &&
    token === whatsappConfig.verifyToken &&
    challenge
  ) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
};

export const receiveWhatsAppWebhook = (req, res) => {
  const signature = req.get("x-hub-signature-256");

  if (!whatsappConfig.appSecret || !signature || !req.rawBody) {
    return res.sendStatus(401);
  }

  const expectedSignature = `sha256=${crypto
    .createHmac("sha256", whatsappConfig.appSecret)
    .update(req.rawBody)
    .digest("hex")}`;

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return res.sendStatus(401);
  }

  const body = req.body;

  if (body.object !== "whatsapp_business_account") {
    return res.sendStatus(404);
  }

  const entries = body.entry || [];

  for (const entry of entries) {
    for (const change of entry.changes || []) {
      if (change.field !== "messages") {
        continue;
      }

      const value = change.value || {};

      for (const message of value.messages || []) {
        const contact = (value.contacts || []).find(
          (item) =>
            item.user_id === message.from_user_id ||
            item.wa_id === message.from,
        );

        const senderId =
          message.from ||
          message.from_user_id ||
          contact?.wa_id ||
          contact?.user_id;

        const senderName = contact?.profile?.name || "WhatsApp User";

        const messageText = message.type === "text" ? message.text?.body : null;

        console.log("Incoming WhatsApp message:", {
          senderId,
          senderName,
          messageId: message.id,
          type: message.type,
          messageText,
          timestamp: message.timestamp,
        });
      }

      for (const status of value.statuses || []) {
        console.log("WhatsApp message status:", {
          messageId: status.id,
          status: status.status,
          recipientId: status.recipient_id,
        });
      }
    }
  }

  return res.sendStatus(200);
};
