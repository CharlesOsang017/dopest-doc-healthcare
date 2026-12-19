const requiredEnvVariables = ["AT_USERNAME", "AT_API_KEY"];

export const validateAfricasTalkingConfig = () => {
  const missingVariables = requiredEnvVariables.filter(
    (variable) => !process.env[variable],
  );

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing Africa's Talking environment variables: ${missingVariables.join(", ")}`,
    );
  }
};

const username = process.env.AT_USERNAME || "sandbox";

const africasTalkingConfig = {
  username,
  apiKey: process.env.AT_API_KEY,
  senderId: process.env.AT_SENDER_ID || null,

  baseUrl:
    username === "sandbox"
      ? "https://api.sandbox.africastalking.com"
      : "https://api.africastalking.com",
};

export default africasTalkingConfig;
