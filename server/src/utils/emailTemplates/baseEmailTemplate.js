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

const baseEmailTemplate = ({
  title,
  subtitle = "",
  content,
  buttonText = null,
  buttonUrl = null,
  preheader = "",
}) => {
  const logoUrl = process.env.EMAIL_LOGO_URL || "";
  const appUrl = process.env.FRONTEND_URL || "";

  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  const safePreheader = escapeHtml(preheader);

  const logo = logoUrl
    ? `
      <img
        src="${escapeHtml(logoUrl)}"
        alt="Dopest Doc Healthcare"
        width="280"
        style="
          width:340px;
          max-width:100%;
          max-height:125px;
          height:auto;
          object-fit:contain;
          margin:0 auto;
          border:0;
          outline:none;
        "
      />
    `
    : `
      <h1 style="
        margin:0;
        color:#123b55;
        font-size:23px;
        font-weight:700;
        letter-spacing:1px;
      ">
        DOPEST DOC
      </h1>
      <p style="
        margin:4px 0 0;
        color:#64748b;
        font-size:10px;
        letter-spacing:2px;
      ">
        HEALTHCARE
      </p>
    `;

  const actionButton =
    buttonText && buttonUrl
      ? `
        <tr>
          <td align="center" style="padding:10px 32px 30px;">
            <a
              href="${escapeHtml(buttonUrl)}"
              style="
                display:inline-block;
                padding:14px 30px;
                background-color:#123b55;
                color:#ffffff;
                text-decoration:none;
                font-size:14px;
                font-weight:600;
                border-radius:6px;
              "
            >
              ${escapeHtml(buttonText)}
            </a>
          </td>
        </tr>
      `
      : "";

  const footerUrl = escapeHtml(appUrl);

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />

        <title>${safeTitle}</title>
      </head>

      <body style="
        margin:0;
        padding:0;
        background-color:#f1f5f9;
        font-family:Arial,Helvetica,sans-serif;
        color:#263746;
      ">

        <!-- PREHEADER -->
        <div style="
          display:none;
          max-height:0;
          overflow:hidden;
          opacity:0;
          color:transparent;
          visibility:hidden;
        ">
          ${safePreheader}
        </div>

        <table
          role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          border="0"
          style="
            background-color:#f1f5f9;
            padding:25px 12px;
          "
        >
          <tr>
            <td align="center">

              <table
                role="presentation"
                width="600"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="
                  width:100%;
                  max-width:600px;
                  background-color:#ffffff;
                  border-radius:10px;
                  overflow:hidden;
                "
              >

                <!-- WHITE LOGO HEADER -->
                <tr>
                  <td
                    align="center"
                    bgcolor="#ffffff"
                    style="
                      background-color:#ffffff;
                      padding:25px 32px 20px;
                      text-align:center;
                    "
                  >
                    ${logo}
                  </td>
                </tr>

                <!-- EMAIL TITLE -->
                <tr>
                  <td style="padding:32px 32px 10px;">

                    <h2 style="
                      margin:0;
                      color:#123b55;
                      font-size:24px;
                      line-height:1.4;
                      font-weight:700;
                    ">
                      ${safeTitle}
                    </h2>

                    ${
                      safeSubtitle
                        ? `
                          <p style="
                            margin:10px 0 0;
                            color:#64748b;
                            font-size:14px;
                            line-height:1.7;
                          ">
                            ${safeSubtitle}
                          </p>
                        `
                        : ""
                    }

                  </td>
                </tr>

                <!-- EMAIL BODY -->
                <tr>
                  <td style="
                    padding:12px 32px 25px;
                    font-size:15px;
                    line-height:1.8;
                    color:#475569;
                  ">
                    ${content}
                  </td>
                </tr>

                <!-- ACTION BUTTON -->
                ${actionButton}

                <!-- FOOTER -->
                <tr>
                  <td
                    bgcolor="#f8fafc"
                    style="
                      background-color:#f8fafc;
                      border-top:1px solid #e2e8f0;
                      padding:25px 32px;
                      text-align:center;
                    "
                  >

                    <p style="
                      margin:0;
                      color:#123b55;
                      font-size:15px;
                      font-weight:700;
                    ">
                      Dopest Doc Healthcare
                    </p>

                    <p style="
                      margin:8px 0;
                      color:#64748b;
                      font-size:12px;
                      line-height:1.6;
                    ">
                      Your health matters. We are here to help.
                    </p>

                    ${
                      footerUrl
                        ? `
                          <p style="
                            margin:12px 0;
                            font-size:12px;
                          ">
                            <a
                              href="${footerUrl}"
                              style="
                                color:#123b55;
                                text-decoration:none;
                                font-weight:600;
                              "
                            >
                              Visit Dopest Doc Healthcare
                            </a>
                          </p>
                        `
                        : ""
                    }

                    <p style="
                      margin:15px 0 0;
                      color:#94a3b8;
                      font-size:11px;
                      line-height:1.6;
                    ">
                      This is an automated notification.
                      Please do not reply directly to this email.
                    </p>

                    <p style="
                      margin:12px 0 0;
                      color:#94a3b8;
                      font-size:11px;
                    ">
                      &copy; ${new Date().getFullYear()}
                      Dopest Doc Healthcare. All rights reserved.
                    </p>

                  </td>
                </tr>

              </table>

            </td>
          </tr>
        </table>

      </body>
    </html>
  `;
};

export default baseEmailTemplate;
