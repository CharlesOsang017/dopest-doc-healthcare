let cachedAccessToken = null;
let tokenExpiresAt = 0;

const getMpesaBaseUrl = () => {
  const environment = process.env.MPESA_ENVIRONMENT?.trim();

  if (environment === "sandbox") {
    return "https://sandbox.safaricom.co.ke";
  }

  if (environment === "production") {
    return "https://api.safaricom.co.ke";
  }

  throw new Error("Invalid M-Pesa environment configuration.");
};

const getNairobiTimestamp = () => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return (
    values.year +
    values.month +
    values.day +
    values.hour +
    values.minute +
    values.second
  );
};

const readJsonResponse = async (response) => {
  const rawBody = await response.text();

  if (!rawBody) {
    return {};
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    return {
      rawResponse: rawBody.slice(0, 1000),
    };
  }
};

export const getMpesaAccessToken = async () => {
  // Keep the existing fresh-token behaviour.
  cachedAccessToken = null;
  tokenExpiresAt = 0;

  const consumerKey = process.env.MPESA_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET?.trim();

  if (!consumerKey || !consumerSecret) {
    throw new Error("M-Pesa API credentials are not configured.");
  }

  const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
    "base64",
  );

  const response = await fetch(
    `${getMpesaBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
    {
      method: "GET",
      headers: {
        Authorization: `Basic ${credentials}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15000),
    },
  );

  const data = await readJsonResponse(response);

  if (!response.ok || !data.access_token) {
    console.error("M-Pesa OAuth error:", {
      httpStatus: response.status,
      error: data.error || null,
      errorDescription: data.error_description || null,
      errorMessage: data.errorMessage || null,
    });

    throw new Error(
      "M-Pesa authentication failed. Check your Daraja credentials and environment.",
    );
  }

  cachedAccessToken = data.access_token.trim();

  const expiresIn = Number(data.expires_in || 3600);

  tokenExpiresAt = Date.now() + Math.max(expiresIn - 60, 30) * 1000;

  return cachedAccessToken;
};

export const initiateMpesaStkPush = async ({
  phoneNumber,
  amount,
  orderNumber,
}) => {
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();
  const callbackUrl = process.env.MPESA_CALLBACK_URL?.trim();

  if (!shortcode || !passkey || !callbackUrl) {
    throw new Error("M-Pesa STK Push configuration is incomplete.");
  }

  if (typeof phoneNumber !== "string" || !/^254[17]\d{8}$/.test(phoneNumber)) {
    throw new Error("A valid Kenyan M-Pesa phone number is required.");
  }

  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new Error("M-Pesa payment amount must be a positive integer.");
  }

  if (!orderNumber) {
    throw new Error("An order reference is required.");
  }

  let parsedCallbackUrl;

  try {
    parsedCallbackUrl = new URL(callbackUrl);
  } catch {
    throw new Error("The M-Pesa callback URL is invalid.");
  }

  if (parsedCallbackUrl.protocol !== "https:") {
    throw new Error("The M-Pesa callback URL must use HTTPS.");
  }

  const accessToken = await getMpesaAccessToken();
  const timestamp = getNairobiTimestamp();

  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString(
    "base64",
  );

  const payload = {
    BusinessShortCode: shortcode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: "CustomerPayBillOnline",
    Amount: amount,
    PartyA: phoneNumber,
    PartyB: shortcode,
    PhoneNumber: phoneNumber,
    CallBackURL: callbackUrl,
    AccountReference: orderNumber,
    TransactionDesc: `Payment for ${orderNumber}`,
  };

  const response = await fetch(
    `${getMpesaBaseUrl()}/mpesa/stkpush/v1/processrequest`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    },
  );

  const data = await readJsonResponse(response);

  console.log("Daraja STK Push response:", {
    httpStatus: response.status,
    responseCode: data.ResponseCode || null,
    responseDescription: data.ResponseDescription || null,
    customerMessage: data.CustomerMessage || null,
    merchantRequestId: data.MerchantRequestID || null,
    checkoutRequestId: data.CheckoutRequestID || null,
  });

  if (!response.ok || data.ResponseCode !== "0") {
    console.error("Daraja STK Push error:", {
      httpStatus: response.status,
      errorCode: data.errorCode || null,
      errorMessage: data.errorMessage || null,
      responseCode: data.ResponseCode || null,
      responseDescription: data.ResponseDescription || null,
      requestId: data.requestId || data.RequestId || null,
    });

    throw new Error(
      data.errorMessage ||
        data.ResponseDescription ||
        "Unable to initiate M-Pesa STK Push.",
    );
  }

  return {
    merchantRequestId: data.MerchantRequestID,
    checkoutRequestId: data.CheckoutRequestID,
    responseCode: data.ResponseCode,
    responseDescription: data.ResponseDescription,
    customerMessage: data.CustomerMessage,
  };
};

export const queryMpesaStkPush = async (checkoutRequestId) => {
  if (!checkoutRequestId || typeof checkoutRequestId !== "string") {
    throw new Error("A valid CheckoutRequestID is required.");
  }

  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();

  if (!shortcode || !passkey) {
    throw new Error("M-Pesa shortcode or passkey is not configured.");
  }

  const accessToken = await getMpesaAccessToken();
  const timestamp = getNairobiTimestamp();

  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString(
    "base64",
  );

  const response = await fetch(
    `${getMpesaBaseUrl()}/mpesa/stkpushquery/v1/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
      signal: AbortSignal.timeout(20000),
    },
  );

  const data = await readJsonResponse(response);

  if (!response.ok) {
    console.error("Daraja STK Query error:", {
      httpStatus: response.status,
      errorCode: data.errorCode || null,
      errorMessage: data.errorMessage || null,
      requestId: data.requestId || data.RequestId || null,
    });

    throw new Error(
      data.errorMessage ||
        data.ResponseDescription ||
        "Unable to query M-Pesa transaction.",
    );
  }

  return data;
};

export const initiateMpesaReversal = async ({
  transactionId,
  amount,
  remarks = "Pharmacy order refund",
  occasion = "Pharmacy refund",
}) => {
  const initiator = process.env.MPESA_INITIATOR_NAME?.trim();
  const securityCredential = process.env.MPESA_SECURITY_CREDENTIAL?.trim();
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const resultUrl = process.env.MPESA_REVERSAL_RESULT_URL?.trim();
  const queueTimeOutUrl = process.env.MPESA_REVERSAL_TIMEOUT_URL?.trim();

  if (
    !initiator ||
    !securityCredential ||
    !shortcode ||
    !resultUrl ||
    !queueTimeOutUrl
  ) {
    throw new Error("Missing M-Pesa Reversal API configuration.");
  }

  if (typeof transactionId !== "string" || !transactionId.trim()) {
    throw new Error("A valid original M-Pesa transaction ID is required.");
  }

  const reversalAmount = Number(amount);

  if (!Number.isSafeInteger(reversalAmount) || reversalAmount <= 0) {
    throw new Error("Reversal amount must be a positive integer.");
  }

  for (const url of [resultUrl, queueTimeOutUrl]) {
    let parsedUrl;

    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("Invalid M-Pesa reversal callback URL.");
    }

    if (parsedUrl.protocol !== "https:") {
      throw new Error("M-Pesa reversal callback URLs must use HTTPS.");
    }
  }

  if (typeof remarks !== "string" || typeof occasion !== "string") {
    throw new Error("Reversal remarks and occasion must be strings.");
  }

  const accessToken = await getMpesaAccessToken();
  const baseUrl = getMpesaBaseUrl();

  const payload = {
    Initiator: initiator,
    SecurityCredential: securityCredential,
    CommandID: "TransactionReversal",
    TransactionID: transactionId.trim(),
    Amount: String(reversalAmount),
    ReceiverParty: shortcode,
    RecieverIdentifierType: "4",
    ResultURL: resultUrl,
    QueueTimeOutURL: queueTimeOutUrl,
    Remarks: remarks.trim().slice(0, 100),
    Occasion: occasion.trim().slice(0, 100),
  };

  const response = await fetch(`${baseUrl}/mpesa/reversal/v1/request`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });

  const responseData = await readJsonResponse(response);

  if (!response.ok) {
    console.error("Daraja reversal API error:", {
      httpStatus: response.status,
      errorCode: responseData.errorCode || null,
      error: responseData.error || null,
      errorMessage: responseData.errorMessage || null,
      responseCode: responseData.ResponseCode || null,
      responseDescription: responseData.ResponseDescription || null,
      requestId: responseData.requestId || responseData.RequestId || null,
    });

    throw new Error(
      responseData.errorMessage ||
        responseData.ResponseDescription ||
        "M-Pesa reversal request failed.",
    );
  }

  console.log("Daraja reversal acknowledgement:", {
    httpStatus: response.status,
    originatorConversationId: responseData.OriginatorConversationID || null,
    conversationId: responseData.ConversationID || null,
    responseCode: responseData.ResponseCode || null,
    responseDescription: responseData.ResponseDescription || null,
  });

  return responseData;
};
