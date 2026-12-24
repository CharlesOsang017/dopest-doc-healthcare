import baseEmailTemplate from "./baseEmailTemplate.js";

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });

const createAppointmentEmail = ({
  title,
  subtitle,
  greeting,
  message,
  doctorName,
  patientName,
  appointmentDate,
  startTime,
  status,
  extraMessage = "",
}) => {
  const safe = (value) => escapeHtml(value || "Not provided");

  const details = `
    <div style="
      margin:24px 0;
      padding:20px;
      background-color:#f0f7fa;
      border-left:4px solid #123b55;
      border-radius:5px;
    ">
      <p style="margin:0 0 12px;font-weight:700;color:#123b55;">
        Appointment details
      </p>

      <p style="margin:6px 0;">
        <strong>Doctor:</strong> Dr. ${safe(doctorName)}
      </p>

      <p style="margin:6px 0;">
        <strong>Patient:</strong> ${safe(patientName)}
      </p>

      <p style="margin:6px 0;">
        <strong>Date:</strong> ${safe(appointmentDate)}
      </p>

      <p style="margin:6px 0;">
        <strong>Time:</strong> ${safe(startTime)}
      </p>

      <p style="margin:6px 0;">
        <strong>Status:</strong> ${safe(status)}
      </p>
    </div>

    ${extraMessage ? `<p style="margin:18px 0;">${safe(extraMessage)}</p>` : ""}
  `;

  const content = `
    <p style="margin:0 0 18px;">
      Hello <strong style="color:#123b55;">${safe(greeting)}</strong>,
    </p>

    <p style="margin:0 0 18px;">
      ${safe(message)}
    </p>

    ${details}

    <p style="margin:18px 0;">
      Thank you for choosing Dopest Doc Healthcare.
    </p>

    <p style="margin:22px 0 0;">
      Warm regards,<br />
      <strong style="color:#123b55;">
        The Dopest Doc Healthcare Team
      </strong>
    </p>
  `;

  const subject = title;

  const html = baseEmailTemplate({
    title,
    subtitle,
    preheader: title,
    content,
  });

  const text = `
${title}

Hello ${greeting},

${message}

Appointment details:
Doctor: Dr. ${doctorName}
Patient: ${patientName}
Date: ${appointmentDate}
Time: ${startTime}
Status: ${status}

${extraMessage}

Thank you for choosing Dopest Doc Healthcare.

The Dopest Doc Healthcare Team.
  `.trim();

  return { subject, html, text };
};

export const createAppointmentApprovedEmail = (details) =>
  createAppointmentEmail({
    ...details,
    title: "Appointment Approved",
    subtitle: "Your appointment has been confirmed.",
    status: "Confirmed",
    message:
      "Good news! Your doctor has approved your appointment. Your appointment is now confirmed.",
  });

export const createAppointmentRejectedEmail = (details) =>
  createAppointmentEmail({
    ...details,
    title: "Appointment Rejected",
    subtitle: "An update regarding your appointment.",
    status: "Rejected",
    message:
      "Unfortunately, your doctor was unable to approve your appointment. Please log in to your account to arrange another appointment.",
  });

export const createAppointmentCancelledEmail = (details) =>
  createAppointmentEmail({
    ...details,
    title: "Appointment Cancelled",
    subtitle: "A patient has cancelled an appointment.",
    status: "Cancelled",
    message:
      "A patient has cancelled their appointment with you. Please review your appointment schedule.",
    extraMessage: details.cancellationReason
      ? `Cancellation reason: ${details.cancellationReason}`
      : "",
  });

export const createAppointmentRescheduledEmail = (details) =>
  createAppointmentEmail({
    ...details,
    title: "Appointment Rescheduled",
    subtitle: "A patient has changed their appointment time.",
    status: "Rescheduled",
    message:
      "A patient has rescheduled their appointment with you. Please review the updated appointment details.",
  });

export const createAppointmentCompletedEmail = (details) =>
  createAppointmentEmail({
    ...details,
    title: "Appointment Completed",
    subtitle: "Your appointment has been completed.",
    status: "Completed",
    message:
      "Your doctor has marked your appointment as completed. Thank you for choosing Dopest Doc Healthcare.",
  });
