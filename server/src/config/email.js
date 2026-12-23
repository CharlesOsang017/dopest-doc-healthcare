const emailConfig = {
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === "true",
  user: process.env.SMTP_USER,
  password: process.env.SMTP_PASSWORD,
  fromName: process.env.EMAIL_FROM_NAME || "Dopest Doc Healthcare",
  fromAddress: process.env.EMAIL_FROM_ADDRESS || process.env.SMTP_USER,
};

export const validateEmailConfig = () => {
  const requiredVariables = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"];

  const missingVariables = requiredVariables.filter(
    (variable) => !process.env[variable],
  );

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing email environment variables: ${missingVariables.join(", ")}`,
    );
  }

  if (!emailConfig.fromAddress) {
    throw new Error("A valid email sender address is required.");
  }

  return emailConfig;
};

export default emailConfig;
