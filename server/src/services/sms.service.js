import africasTalkingConfig, {
  validateAfricasTalkingConfig,
} from "../config/africasTalking.js";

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

  const payload = new URLSearchParams({
    username: africasTalkingConfig.username,
    to: recipients.join(","),
    message: message.trim(),
  });

  if (africasTalkingConfig.senderId) {
    payload.append("from", africasTalkingConfig.senderId);
  }

  const url = `${africasTalkingConfig.baseUrl}/version1/messaging`;

  // const response = await fetch(url, {
  //   method: "POST",
  //   headers: {
  //     apiKey: africasTalkingConfig.apiKey,
  //     Accept: "application/json",
  //     "Content-Type": "application/x-www-form-urlencoded",
  //   },
  //   body: payload,
  // });

  let response;

  console.log("Africa's Talking request diagnostic:", {
    url,
    username: africasTalkingConfig.username,
    recipientCount: recipients.length,
    recipientPrefix: recipients[0]?.slice(0, 4),
    messageLength: message.trim().length,
    senderIdConfigured: Boolean(africasTalkingConfig.senderId),
    contentType: "application/x-www-form-urlencoded",
  });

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
      syscall: error.cause?.syscall,
      hostname: error.cause?.hostname,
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
