import { sendWhatsAppTextMessage } from "./whatsapp.service.js";

const welcomeMessage = `Welcome to Dopest Doc Healthcare! 👋

Your healthcare assistant is ready to help.

Please choose a service:

1. Order medicine
2. Find a doctor
3. Speak to support
4. My account

Reply with the number of your choice.

Type HELP at any time to see this menu.`;

export const processWhatsAppMessage = async (senderId, message) => {
  if (!senderId || typeof senderId !== "string") {
    throw new Error("A valid WhatsApp sender ID is required.");
  }

  const normalizedMessage = String(message || "")
    .trim()
    .toLowerCase();

  if (!normalizedMessage) {
    return null;
  }

  let reply;

  if (
    ["hi", "hello", "hey", "start", "menu", "help"].includes(normalizedMessage)
  ) {
    reply = welcomeMessage;
  } else {
    switch (normalizedMessage) {
      case "1":
        reply = `💊 Medicine Ordering

You selected medicine ordering.

To continue, we will first need to securely link your WhatsApp number to your Dopest Doc patient account.

Account verification will be introduced before any prescription or order information is accessed.`;
        break;

      case "2":
        reply = `👨‍⚕️ Find a Doctor

Doctor discovery is coming soon.

You will be able to find healthcare professionals through Dopest Doc.

Reply MENU to return to the main menu.`;
        break;

      case "3":
        reply = `💬 Customer Support

Thank you for contacting Dopest Doc Healthcare.

Our support team will assist you.

Reply MENU to return to the main menu.`;
        break;

      case "4":
        reply = `👤 My Account

Secure patient account linking is required before accessing your account.

Reply MENU to return to the main menu.`;
        break;

      default:
        reply = `Sorry, I didn't understand that command.

Please reply with:
1 - Order medicine
2 - Find a doctor
3 - Speak to support
4 - My account

Or type HELP to see the main menu.`;
    }
  }

  return sendWhatsAppTextMessage(senderId, reply);
};
