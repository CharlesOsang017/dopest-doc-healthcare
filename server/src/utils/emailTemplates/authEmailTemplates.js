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

export const createWelcomeEmail = ({ name }) => {
  const safeName = escapeHtml(name || "there");
  const loginUrl = `${(
    process.env.FRONTEND_URL || "http://localhost:5173"
  ).replace(/\/$/, "")}/login`;

  const subject = "Welcome to Dopest Doc Healthcare";

  const message = `Hello ${name || "there"}, welcome to Dopest Doc Healthcare! Your account has been created successfully. You can now access our healthcare services.`;

  const content = `
    <p style="margin:0 0 18px;">
      Hello <strong style="color:#123b55;">${safeName}</strong>,
    </p>

    <p style="margin:0 0 18px;">
      Welcome to Dopest Doc Healthcare! We're delighted to have you
      join our healthcare community.
    </p>

    <p style="margin:0 0 18px;">
      Your account has been successfully created. You can now access
      our platform and explore the healthcare services available to you.
    </p>

    <div style="
      margin:24px 0;
      padding:20px;
      background-color:#f0f7fa;
      border-left:4px solid #123b55;
      border-radius:5px;
    ">
      <p style="
        margin:0 0 8px;
        color:#123b55;
        font-size:15px;
        font-weight:700;
      ">
        Your healthcare journey starts here.
      </p>

      <p style="margin:0;font-size:14px;color:#475569;">
        Access healthcare services, manage your appointments
        and stay connected with your healthcare providers.
      </p>
    </div>

    <p style="margin:18px 0 0;">
      Thank you for choosing Dopest Doc Healthcare. We look forward
      to supporting your healthcare journey.
    </p>

    <p style="margin:22px 0 0;">
      Warm regards,<br />
      <strong style="color:#123b55;">
        The Dopest Doc Healthcare Team
      </strong>
    </p>
  `;

  const html = baseEmailTemplate({
    title: "Welcome to Dopest Doc Healthcare!",
    subtitle: "We're happy to have you with us.",
    preheader: "Your Dopest Doc Healthcare account is ready.",
    content,
    buttonText: "Access Your Account",
    buttonUrl: loginUrl,
  });

  const text = `
Welcome to Dopest Doc Healthcare!

Hello ${name || "there"},

Your account has been successfully created.

You can now access our healthcare services using your account.

Access your account: ${loginUrl}

Thank you for choosing Dopest Doc Healthcare.

The Dopest Doc Healthcare Team.
  `.trim();

  return {
    subject,
    html,
    text,
  };
};
