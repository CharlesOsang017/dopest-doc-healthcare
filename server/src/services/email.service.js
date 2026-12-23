import nodemailer from "nodemailer";
import emailConfig, { validateEmailConfig } from "../config/email.js";

let transporter = null;

const getEmailTransporter = () => {
  const config = validateEmailConfig();

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.password,
      },
    });
  }

  return transporter;
};

export const sendEmail = async ({ to, subject, text, html, attachments }) => {
  if (
    !to ||
    (Array.isArray(to) && to.length === 0) ||
    (typeof to === "string" && !to.trim())
  ) {
    throw new Error("At least one valid email recipient is required.");
  }

  if (typeof subject !== "string" || !subject.trim()) {
    throw new Error("A valid email subject is required.");
  }

  if (
    (!text || typeof text !== "string") &&
    (!html || typeof html !== "string")
  ) {
    throw new Error("Email must contain either text or HTML content.");
  }

  const config = validateEmailConfig();
  const mailTransporter = getEmailTransporter();

  const from = `"${config.fromName}" <${config.fromAddress}>`;

  return mailTransporter.sendMail({
    from,
    to,
    subject: subject.trim(),
    ...(text ? { text } : {}),
    ...(html ? { html } : {}),
    ...(attachments ? { attachments } : {}),
  });
};

export const verifyEmailConnection = async () => {
  const mailTransporter = getEmailTransporter();

  return mailTransporter.verify();
};
