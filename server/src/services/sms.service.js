import africasTalkingConfig, {
  validateAfricasTalkingConfig,
} from "../config/africasTalking.js";

const normalizePhoneNumber = (phone) => {
  let number = String(phone)
    .trim()
    .replace(/[\s()-]/g, "");

  // Convert Kenyan local format: 0746XXXXXX -> +254746XXXXXX
  if (/^0[17]\d{8}$/.test(number)) {
    return `+254${number.slice(1)}`;
  }

  // Convert Kenyan format without the plus: 254746XXXXXX
  if (/^254[17]\d{8}$/.test(number)) {
    return `+${number}`;
  }

  // Convert Kenyan mobile format without the country code.
  if (/^[17]\d{8}$/.test(number)) {
    return `+254${number}`;
  }

  // Preserve already international numbers.
  if (/^\+[1-9]\d{7,14}$/.test(number)) {
    return number;
  }

  throw new Error(`Invalid recipient phone number: ${phone}`);
};

export const sendSms = async (to, message) => {
  validateAfricasTalkingConfig();

  const recipients = Array.isArray(to) ? to : [to];

  if (
    recipients.length === 0 ||
    recipients.some((number) => typeof number !== "string" || !number.trim())
  ) {
    throw new Error("A valid recipient phone number is required.");
  }

  if (typeof message !== "string" || !message.trim()) {
    throw new Error("A non-empty SMS message is required.");
  }

  const normalizedRecipients = recipients.map(normalizePhoneNumber);

  const payload = new URLSearchParams({
    username: africasTalkingConfig.username,
    to: normalizedRecipients.join(","),
    message: message.trim(),
  });

  if (africasTalkingConfig.senderId) {
    payload.append("from", africasTalkingConfig.senderId);
  }

  const url = `${africasTalkingConfig.baseUrl}/version1/messaging`;

  console.log("Africa's Talking request:", {
    recipientCount: normalizedRecipients.length,
    recipientPrefix: normalizedRecipients[0]?.slice(0, 4),
    messageLength: message.trim().length,
  });

  let response;

  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        apiKey: africasTalkingConfig.apiKey,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: payload,
    });
  } catch (error) {
    console.error("Africa's Talking network error:", {
      message: error.message,
      cause: error.cause?.message,
      code: error.cause?.code,
    });

    throw error;
  }

  const responseText = await response.text();

  let data;

  try {
    data = JSON.parse(responseText);
  } catch {
    const error = new Error(
      `Africa's Talking returned a non-JSON response: ${responseText.slice(0, 500)}`,
    );

    error.status = response.status;
    throw error;
  }

  console.log("Africa's Talking provider response:", {
    httpStatus: response.status,
    message: data?.SMSMessageData?.Message,
    recipients: data?.SMSMessageData?.Recipients?.map((recipient) => ({
      number: recipient.number,
      status: recipient.status,
      statusCode: recipient.statusCode,
      messageId: recipient.messageId,
      cost: recipient.cost,
    })),
  });
  console.log("Africa's Talking raw response:", JSON.stringify(data, null, 2));
  if (!response.ok) {
    const error = new Error(
      data?.SMSMessageData?.Message || "Africa's Talking SMS request failed.",
    );

    error.status = response.status;
    error.details = data;

    throw error;
  }

  const recipientResults = data?.SMSMessageData?.Recipients || [];

  const failedRecipients = recipientResults.filter(
    (recipient) => ![100, 101, 102].includes(recipient.statusCode),
  );

  if (failedRecipients.length > 0) {
    const error = new Error(
      "Africa's Talking could not process one or more SMS recipients.",
    );

    error.status = 502;
    error.details = failedRecipients;

    throw error;
  }

  return data;
};
