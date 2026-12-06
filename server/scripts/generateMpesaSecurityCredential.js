import "dotenv/config";
import fs from "node:fs";
import crypto from "node:crypto";

const initiatorPassword = process.env.MPESA_INITIATOR_PASSWORD;

const certificatePath =
  process.env.MPESA_CERTIFICATE_PATH || "./certificates/sandbox-cert.cer";

if (!initiatorPassword) {
  throw new Error("MPESA_INITIATOR_PASSWORD is missing from .env");
}

if (!fs.existsSync(certificatePath)) {
  throw new Error(`Certificate not found: ${certificatePath}`);
}

try {
  const certificateBuffer = fs.readFileSync(certificatePath);

  const certificate = new crypto.X509Certificate(certificateBuffer);

  const encryptedCredential = crypto.publicEncrypt(
    {
      key: certificate.publicKey,
      padding: crypto.constants.RSA_PKCS1_PADDING,
    },
    Buffer.from(initiatorPassword, "utf8"),
  );

  console.log("\nEncrypted Daraja Security Credential:\n");
  console.log(encryptedCredential.toString("base64"));
  console.log(
    "\nCopy this value into MPESA_SECURITY_CREDENTIAL in your .env file.",
  );
} catch (error) {
  console.error("Credential generation failed:", error.message);
  process.exitCode = 1;
}
