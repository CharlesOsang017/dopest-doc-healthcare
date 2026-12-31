import { sendWhatsAppTextMessage } from "./whatsapp.service.js";
import WhatsAppVerification from "../models/whatsappVerification.model.js";
import {
  requestWhatsAppOtp,
  verifyWhatsAppOtp,
} from "./whatsappVerification.service.js";
import WhatsAppChatSession from "../models/whatsappChatSession.model.js";
import User from "../models/user.model.js";
import Prescription from "../models/prescription.model.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import { createPharmacyOrderForPatient } from "./pharmacyOrder.service.js";
import crypto from "crypto";

const welcomeMessage = `Welcome to Dopest Doc Healthcare! 👋

Your healthcare assistant is ready to help.

Please choose a service:

1. Order medicine
2. Find a doctor
3. Speak to support
4. My account

Reply with the number of your choice.

Type HELP at any time to see this menu.`;

const sendReply = (senderId, message) =>
  sendWhatsAppTextMessage(senderId, message);

export const processWhatsAppMessage = async (senderId, message) => {
  if (!senderId || typeof senderId !== "string") {
    throw new Error("A valid WhatsApp sender ID is required.");
  }

  const normalizedMessage = String(message || "").trim();
  const command = normalizedMessage.toLowerCase();

  if (!command) {
    return null;
  }

  const session = await getChatSession(senderId);

  const isMenuCommand = [
    "hi",
    "hello",
    "hey",
    "start",
    "menu",
    "help",
  ].includes(command);

  // Never interrupt an order whose submission outcome is unresolved.
  if (session.state === "placing_order") {
    if (command === "cancel" || isMenuCommand) {
      return sendReply(
        senderId,
        "Your order submission is still being processed. It cannot be cancelled while its outcome is unresolved. Please wait or send CONFIRM again to check its status.",
      );
    }

    return handleOrderConfirmation(senderId, session, {
      recover: true,
    });
  }

  // Handle pending SMS verification.
  const pendingVerification = await WhatsAppVerification.findOne({
    whatsappUserId: senderId,
    verified: false,
  });

  if (pendingVerification) {
    const result = await verifyWhatsAppOtp(senderId, normalizedMessage);

    return sendReply(senderId, result.message);
  }

  // Start account linking when a Kenyan phone number is received.
  if (/^(?:\+?254|0)?[17]\d{8}$/.test(normalizedMessage)) {
    const result = await requestWhatsAppOtp(senderId, normalizedMessage);

    return sendReply(senderId, result.message);
  }

  // Cancel the current operation.
  if (command === "cancel") {
    session.state = "idle";
    session.data = {};
    session.patient = null;
    await session.save();

    return sendReply(
      senderId,
      "Your current operation has been cancelled. Type MENU to see available services.",
    );
  }

  // Return to the main menu.
  if (isMenuCommand) {
    session.state = "idle";
    session.data = {};
    session.patient = null;
    await session.save();

    return sendReply(senderId, welcomeMessage);
  }

  // Continue an existing ordering conversation.
  switch (session.state) {
    case "awaiting_prescription":
      return handlePrescriptionSelection(senderId, session, normalizedMessage);

    case "awaiting_medicine":
      return handleMedicineSelection(senderId, session, normalizedMessage);

    case "awaiting_pharmacy_medicine":
      return handlePharmacyMedicineSelection(
        senderId,
        session,
        normalizedMessage,
      );

    case "awaiting_quantity":
      return handleQuantitySelection(senderId, session, normalizedMessage);

    case "awaiting_fulfillment":
      return handleFulfillmentSelection(senderId, session, normalizedMessage);

    case "awaiting_delivery_address":
      return handleDeliveryAddress(senderId, session, normalizedMessage);

    case "awaiting_payment":
      return handlePaymentSelection(senderId, session, normalizedMessage);

    case "awaiting_order_confirmation":
      if (command === "confirm") {
        return handleOrderConfirmation(senderId, session);
      }

      return sendReply(
        senderId,
        "Reply CONFIRM to place your order or CANCEL to stop.",
      );

    default:
      break;
  }

  // Main menu options.
  if (command === "1") {
    const patient = await getLinkedPatient(senderId);

    if (!patient) {
      return sendReply(
        senderId,
        `Before ordering medicine, link your WhatsApp account to your patient account.

Please enter the Kenyan phone number registered on your patient account.

Example: 0712345678`,
      );
    }

    return startPrescriptionSelection(senderId, patient, session);
  }

  if (command === "2") {
    return sendReply(
      senderId,
      `👨‍⚕️ Find a Doctor

Doctor discovery is coming soon.

Type MENU to return to the main menu.`,
    );
  }

  if (command === "3") {
    return sendReply(
      senderId,
      `💬 Speak to Support

Please contact Dopest Doc support for assistance.

Type MENU to return to the main menu.`,
    );
  }

  if (command === "4") {
    const patient = await getLinkedPatient(senderId);

    if (!patient) {
      return sendReply(
        senderId,
        "Your WhatsApp account is not linked to a patient account. Please enter your registered Kenyan phone number.",
      );
    }

    return sendReply(
      senderId,
      `👤 My Account

Your patient account is linked successfully.

Type MENU to return to the main menu.`,
    );
  }

  return sendReply(senderId, welcomeMessage);
};

export const getChatSession = async (whatsappUserId) => {
  const now = new Date();
  const normalExpiry = new Date(now.getTime() + 30 * 60 * 1000);
  const orderExpiry = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  let session = await WhatsAppChatSession.findOne({
    whatsappUserId,
  });

  if (!session) {
    try {
      session = await WhatsAppChatSession.create({
        whatsappUserId,
        state: "idle",
        data: {},
        expiresAt: normalExpiry,
      });
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }

      session = await WhatsAppChatSession.findOne({
        whatsappUserId,
      });
    }
  }

  if (!session) {
    throw new Error("Unable to retrieve WhatsApp chat session.");
  }

  // Never discard an unresolved order or its idempotency key.
  if (session.state === "placing_order") {
    session.expiresAt = orderExpiry;
    await session.save();
    return session;
  }

  // Reset expired ordinary conversations.
  if (session.expiresAt && session.expiresAt <= now) {
    session.patient = null;
    session.state = "idle";
    session.data = {};
  }

  // Ordinary conversations retain a 30-minute expiry.
  session.expiresAt = normalExpiry;
  await session.save();

  return session;
};

export const getLinkedPatient = async (whatsappUserId) => {
  return User.findOne({
    "whatsappAccount.userId": whatsappUserId,
    "whatsappAccount.isVerified": true,
    role: "patient",
    isActive: true,
  }).select("_id firstName lastName phone");
};

export const getPatientPrescriptions = async (patientId) => {
  return Prescription.find({
    patient: patientId,
    status: "issued",
  })
    .sort({ issuedAt: -1 })
    .limit(10)
    .select("_id items issuedAt doctor")
    .populate("doctor", "firstName lastName");
};

export const startPrescriptionSelection = async (
  senderId,
  patient,
  session,
) => {
  const prescriptions = await getPatientPrescriptions(patient._id);

  if (prescriptions.length === 0) {
    session.patient = patient._id;
    session.state = "idle";
    session.data = {};
    await session.save();

    return sendReply(
      senderId,
      `You don't currently have any active prescriptions available for medicine ordering.

Please consult your doctor if you need a prescription.

Reply MENU to return to the main menu.`,
    );
  }

  session.patient = patient._id;
  session.state = "awaiting_prescription";
  session.data = {
    prescriptionIds: prescriptions.map((prescription) =>
      prescription._id.toString(),
    ),
  };

  await session.save();

  const prescriptionList = prescriptions
    .map((prescription, index) => {
      const medicines = prescription.items
        .map((item) => {
          const strength = item.strength ? ` (${item.strength})` : "";
          return `   • ${item.medicationName}${strength} — Qty: ${item.quantity}`;
        })
        .join("\n");

      return `${index + 1}. ${new Date(
        prescription.issuedAt,
      ).toLocaleDateString("en-KE")}\n${medicines}`;
    })
    .join("\n\n");

  return sendReply(
    senderId,
    `Your active prescriptions:

${prescriptionList}

Reply with the number of the prescription you want to use.`,
  );
};

export const handlePrescriptionSelection = async (senderId, session, input) => {
  const selection = Number(input);

  if (
    !Number.isInteger(selection) ||
    selection < 1 ||
    selection > (session.data?.prescriptionIds || []).length
  ) {
    return sendReply(
      senderId,
      "Invalid selection. Please reply with the number of a prescription in the list.",
    );
  }

  const prescriptionId = session.data.prescriptionIds[selection - 1];

  const prescription = await Prescription.findOne({
    _id: prescriptionId,
    patient: session.patient,
    status: "issued",
  });

  if (!prescription || prescription.items.length === 0) {
    session.state = "idle";
    session.data = {};
    await session.save();

    return sendReply(
      senderId,
      "That prescription is no longer available. Please type 1 to start medicine ordering again.",
    );
  }

  session.state = "awaiting_medicine";
  session.data = {
    prescriptionId: prescription._id.toString(),
    medicines: prescription.items.map((item) => ({
      prescriptionItemId: item._id.toString(),
      medicationName: item.medicationName,
      strength: item.strength,
      quantity: item.quantity,
    })),
  };

  await session.save();

  const medicineList = prescription.items
    .map((item, index) => {
      const strength = item.strength ? ` (${item.strength})` : "";

      return `${index + 1}. ${item.medicationName}${strength} — prescribed quantity: ${item.quantity}`;
    })
    .join("\n");

  return sendReply(
    senderId,
    `Prescription selected successfully.

Which medicine would you like to order?

${medicineList}

Reply with the medicine number.`,
  );
};

export const findAvailablePharmacyMedicines = async (prescribedMedicine) => {
  const escapeRegex = (value) =>
    String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const medicineNameRegex = new RegExp(
    `^${escapeRegex(prescribedMedicine.medicationName)}$`,
    "i",
  );

  const prescribedStrength = String(prescribedMedicine.strength || "").trim();

  const strengthFilter = prescribedStrength
    ? new RegExp(`^${escapeRegex(prescribedStrength)}$`, "i")
    : { $in: ["", null] };

  const pharmacies = await ChemistProfile.find({
    isVerified: true,
    isAcceptingOrders: true,
  }).select("_id");

  if (pharmacies.length === 0) {
    return [];
  }

  const medicineFilter = {
    pharmacy: { $in: pharmacies.map((pharmacy) => pharmacy._id) },
    $or: [
      { medicineName: medicineNameRegex },
      { genericName: medicineNameRegex },
    ],
    strength: strengthFilter,
    isAvailable: true,
    stockQuantity: { $gt: 0 },
    $and: [
      {
        $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }],
      },
    ],
  };

  return PharmacyMedicine.find(medicineFilter)
    .sort({ price: 1 })
    .limit(10)
    .populate("pharmacy", "pharmacyName address isVerified isAcceptingOrders")
    .select(
      "medicineName genericName brandName strength dosageForm price stockQuantity pharmacy",
    );
};

export const showPharmacyMedicineOptions = async (
  senderId,
  session,
  prescribedMedicine,
) => {
  const listings = await findAvailablePharmacyMedicines(prescribedMedicine);

  if (listings.length === 0) {
    return sendReply(
      senderId,
      `Sorry, ${prescribedMedicine.medicationName} ${
        prescribedMedicine.strength || ""
      } is currently unavailable at verified pharmacies accepting orders.

Reply with another medicine number to check another prescription item, or MENU to return to the main menu.`,
    );
  }

  session.state = "awaiting_pharmacy_medicine";
  session.data = {
    ...session.data,
    pharmacyMedicineIds: listings.map((listing) => listing._id.toString()),
    prescribedMedicine,
  };

  await session.save();

  const options = listings
    .map((listing, index) => {
      const pharmacyName =
        listing.pharmacy?.pharmacyName || "Verified pharmacy";

      return `${index + 1}. ${listing.medicineName} ${
        listing.strength || ""
      } (${listing.dosageForm || "Medicine"})
   Pharmacy: ${pharmacyName}
   Price: KES ${listing.price}
   Available stock: ${listing.stockQuantity}`;
    })
    .join("\n\n");

  return sendReply(
    senderId,
    `Available pharmacy listings:

${options}

Reply with the listing number you want to order.`,
  );
};

export const handleMedicineSelection = async (senderId, session, input) => {
  const medicines = session.data?.medicines || [];
  const selection = Number(input);

  if (
    !Number.isInteger(selection) ||
    selection < 1 ||
    selection > medicines.length
  ) {
    return sendReply(
      senderId,
      "Invalid selection. Please reply with a medicine number from your prescription.",
    );
  }

  const prescribedMedicine = medicines[selection - 1];

  return showPharmacyMedicineOptions(senderId, session, prescribedMedicine);
};

export const handlePharmacyMedicineSelection = async (
  senderId,
  session,
  input,
) => {
  const listingIds = session.data?.pharmacyMedicineIds || [];
  const selection = Number(input);

  if (
    !Number.isInteger(selection) ||
    selection < 1 ||
    selection > listingIds.length
  ) {
    return sendReply(
      senderId,
      "Invalid selection. Please reply with a pharmacy listing number from the list.",
    );
  }

  const medicineId = listingIds[selection - 1];

  const medicine = await PharmacyMedicine.findOne({
    _id: medicineId,
    isAvailable: true,
    stockQuantity: { $gt: 0 },
    $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }],
  }).populate("pharmacy", "pharmacyName address isVerified isAcceptingOrders");

  if (
    !medicine ||
    !medicine.pharmacy ||
    !medicine.pharmacy.isVerified ||
    !medicine.pharmacy.isAcceptingOrders
  ) {
    session.state = "awaiting_medicine";
    session.data = {
      ...session.data,
      pharmacyMedicineIds: [],
    };

    await session.save();

    return sendReply(
      senderId,
      "That pharmacy listing is no longer available. Please select another medicine from your prescription.",
    );
  }

  session.state = "awaiting_quantity";
  session.data = {
    ...session.data,
    selectedMedicineId: medicine._id.toString(),
    selectedPharmacyName: medicine.pharmacy.pharmacyName,
    selectedMedicineName: medicine.medicineName,
    selectedMedicineStrength: medicine.strength,
    selectedPharmacyId: medicine.pharmacy._id.toString(),
    selectedMedicinePrice: medicine.price,
    maximumQuantity: Math.min(
      medicine.stockQuantity,
      session.data.prescribedMedicine.quantity,
    ),
  };

  await session.save();

  return sendReply(
    senderId,
    `You selected:

${medicine.medicineName} ${medicine.strength || ""}
Pharmacy: ${medicine.pharmacy.pharmacyName}
Price: KES ${medicine.price}
Available stock: ${medicine.stockQuantity}
Maximum quantity allowed by your prescription: ${session.data.maximumQuantity}

How many units would you like to order?`,
  );
};

export const handleQuantitySelection = async (senderId, session, input) => {
  const quantity = Number(input);
  const maximumQuantity = Number(session.data?.maximumQuantity || 0);

  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > maximumQuantity
  ) {
    return sendReply(
      senderId,
      `Please enter a valid whole number between 1 and ${maximumQuantity}. This limit is based on your prescription quantity and available stock.`,
    );
  }

  session.data = {
    ...session.data,
    selectedQuantity: quantity,
    estimatedSubtotal: quantity * session.data.selectedMedicinePrice,
  };

  session.state = "awaiting_fulfillment";
  await session.save();

  return sendReply(
    senderId,
    `Quantity: ${quantity}
Estimated subtotal: KES ${session.data.estimatedSubtotal}

How would you like to receive your medicine?

1. Delivery
2. Pharmacy pickup

Reply with 1 or 2.`,
  );
};

export const handleFulfillmentSelection = async (senderId, session, input) => {
  if (input === "1") {
    session.data = {
      ...session.data,
      fulfillmentMethod: "delivery",
    };

    session.state = "awaiting_delivery_address";
    await session.save();

    return sendReply(
      senderId,
      `Please provide your delivery details in this format:

Recipient name
Phone number
Street/building
City
County

Example:
John Doe
0712345678
Kenyatta Avenue
Nairobi
Nairobi

Please send all five details, each on a separate line.`,
    );
  }

  if (input === "2") {
    session.data = {
      ...session.data,
      fulfillmentMethod: "pickup",
    };

    session.state = "awaiting_payment";
    await session.save();

    return sendReply(
      senderId,
      `You've selected pharmacy pickup.

How would you like to pay?

1. M-Pesa
2. Cash on pickup

Reply with 1 or 2.`,
    );
  }

  return sendReply(
    senderId,
    "Invalid option. Reply 1 for delivery or 2 for pharmacy pickup.",
  );
};

export const handleDeliveryAddress = async (senderId, session, input) => {
  const details = input
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);

  if (details.length !== 5) {
    return sendReply(
      senderId,
      `Please provide all five delivery details, each on a separate line:

Recipient name
Phone number
Street/building
City
County`,
    );
  }

  const [recipientName, phone, street, city, county] = details;

  const fieldLimits = [
    { name: "Recipient name", value: recipientName, max: 150 },
    { name: "Phone number", value: phone, max: 30 },
    { name: "Street/building", value: street, max: 200 },
    { name: "City", value: city, max: 100 },
    { name: "County", value: county, max: 100 },
  ];

  const oversizedField = fieldLimits.find(
    ({ value, max }) => value.length > max,
  );

  if (oversizedField) {
    return sendReply(
      senderId,
      `${oversizedField.name} is too long. Please keep it within ${oversizedField.max} characters and send all five delivery details again.`,
    );
  }

  if (!/^(?:\+?254|0)?[17]\d{8}$/.test(phone)) {
    return sendReply(
      senderId,
      "Please provide a valid Kenyan phone number, such as 0712345678.",
    );
  }

  session.data = {
    ...session.data,
    fulfillmentMethod: "delivery",
    deliveryAddress: {
      recipientName,
      phone,
      street,
      city,
      county,
      country: "Kenya",
    },
  };

  session.state = "awaiting_payment";
  await session.save();

  return sendReply(
    senderId,
    `Delivery details saved.

Recipient: ${recipientName}
Phone: ${phone}
Address: ${street}, ${city}, ${county}, Kenya

How would you like to pay?

1. M-Pesa
2. Cash on delivery

Reply with 1 or 2.`,
  );
};

export const handlePaymentSelection = async (senderId, session, input) => {
  const fulfillmentMethod = session.data?.fulfillmentMethod;

  if (!["delivery", "pickup"].includes(fulfillmentMethod)) {
    session.state = "idle";
    session.data = {};
    session.patient = null;
    await session.save();

    return sendReply(
      senderId,
      "Your fulfillment details are missing. Please start again by typing 1.",
    );
  }

  if (input !== "1" && input !== "2") {
    const cashOption =
      fulfillmentMethod === "delivery" ? "cash on delivery" : "cash on pickup";

    return sendReply(
      senderId,
      `Invalid option. Reply 1 for M-Pesa or 2 for ${cashOption}.`,
    );
  }

  const paymentMethod =
    input === "1"
      ? "mpesa"
      : fulfillmentMethod === "delivery"
        ? "cash-on-delivery"
        : "cash-on-pickup";

  session.data = {
    ...session.data,
    paymentMethod,
  };

  session.state = "awaiting_order_confirmation";
  await session.save();

  const paymentLabel =
    paymentMethod === "mpesa"
      ? "M-Pesa"
      : paymentMethod === "cash-on-delivery"
        ? "Cash on delivery"
        : "Cash on pickup";

  return sendReply(
    senderId,
    `Your order summary:

Selected pharmacy: ${session.data.selectedPharmacyName || "Your selected pharmacy"}
Medicine: ${session.data.selectedMedicineName || "Selected medicine"}
Quantity: ${session.data.selectedQuantity}
Estimated subtotal: KES ${session.data.estimatedSubtotal}
Fulfillment: ${fulfillmentMethod === "delivery" ? "Delivery" : "Pharmacy pickup"}
Payment method: ${paymentLabel}

Reply CONFIRM to place your order or CANCEL to stop.`,
  );
};

export const handleOrderConfirmation = async (
  senderId,
  session,
  { recover = false } = {},
) => {
  const existingIdempotencyKey = session.data?.idempotencyKey;

  if (recover && !existingIdempotencyKey) {
    return sendReply(
      senderId,
      "We couldn't recover your previous order request because its reference is missing. Please contact support before starting another order.",
    );
  }

  const idempotencyKey = existingIdempotencyKey || crypto.randomUUID();

  const lockToken = crypto.randomUUID();
  const now = new Date();
  const lockExpiry = new Date(now.getTime() + 5 * 60 * 1000);

  // Keep unresolved order sessions alive for seven days.
  const orderSessionExpiry = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  let claimedSession;

  if (recover) {
    claimedSession = await WhatsAppChatSession.findOneAndUpdate(
      {
        _id: session._id,
        state: "placing_order",
        "data.idempotencyKey": idempotencyKey,
        $or: [
          { "data.recoveryLockUntil": { $exists: false } },
          { "data.recoveryLockUntil": null },
          { "data.recoveryLockUntil": { $lte: now } },
        ],
      },
      {
        $set: {
          "data.recoveryLockToken": lockToken,
          "data.recoveryLockUntil": lockExpiry,
          expiresAt: orderSessionExpiry,
        },
      },
      { new: true },
    );
  } else {
    claimedSession = await WhatsAppChatSession.findOneAndUpdate(
      {
        _id: session._id,
        state: "awaiting_order_confirmation",
      },
      {
        $set: {
          state: "placing_order",
          "data.idempotencyKey": idempotencyKey,
          "data.recoveryLockToken": lockToken,
          "data.recoveryLockUntil": lockExpiry,
          expiresAt: orderSessionExpiry,
        },
      },
      { new: true },
    );
  }

  if (!claimedSession) {
    return sendReply(
      senderId,
      "Your order is already being processed, or this confirmation has expired. Please wait a little and try again.",
    );
  }

  const resetSession = async () => {
    await WhatsAppChatSession.findOneAndUpdate(
      {
        _id: claimedSession._id,
        state: "placing_order",
        "data.idempotencyKey": idempotencyKey,
        "data.recoveryLockToken": lockToken,
      },
      {
        $set: {
          state: "idle",
          data: {},
          patient: null,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      },
    );
  };

  const releaseRecoveryLease = async () => {
    await WhatsAppChatSession.updateOne(
      {
        _id: claimedSession._id,
        state: "placing_order",
        "data.idempotencyKey": idempotencyKey,
        "data.recoveryLockToken": lockToken,
      },
      {
        $set: {
          "data.recoveryLockUntil": new Date(),
        },
        $unset: {
          "data.recoveryLockToken": 1,
        },
      },
    );
  };

  try {
    const patient = await getLinkedPatient(senderId);

    if (
      !patient ||
      patient._id.toString() !== claimedSession.patient?.toString()
    ) {
      await resetSession();

      return sendReply(
        senderId,
        "Your patient account could not be verified. Please type MENU and link your account again.",
      );
    }

    const {
      selectedMedicineId,
      selectedQuantity,
      prescriptionId,
      fulfillmentMethod,
      deliveryAddress,
      paymentMethod,
    } = claimedSession.data;

    if (
      !selectedMedicineId ||
      !selectedQuantity ||
      !prescriptionId ||
      !["delivery", "pickup"].includes(fulfillmentMethod) ||
      !["mpesa", "cash-on-delivery", "cash-on-pickup"].includes(paymentMethod)
    ) {
      await resetSession();

      return sendReply(
        senderId,
        "Your order details are incomplete or invalid. Please start again by typing 1.",
      );
    }

    if (
      fulfillmentMethod === "delivery" &&
      (!deliveryAddress || paymentMethod === "cash-on-pickup")
    ) {
      await resetSession();

      return sendReply(
        senderId,
        "Your delivery address or payment details are invalid. Please restart your order by typing 1.",
      );
    }

    if (
      fulfillmentMethod === "pickup" &&
      paymentMethod === "cash-on-delivery"
    ) {
      await resetSession();

      return sendReply(
        senderId,
        "Your pickup payment details are invalid. Please restart your order by typing 1.",
      );
    }

    const order = await createPharmacyOrderForPatient({
      patientId: patient._id,
      idempotencyKey,
      source: "whatsapp",
      orderData: {
        items: [
          {
            medicineId: selectedMedicineId,
            quantity: selectedQuantity,
            prescriptionId,
          },
        ],
        fulfillmentMethod,
        ...(deliveryAddress ? { deliveryAddress } : {}),
        paymentMethod,
      },
    });

    const paymentLabel =
      paymentMethod === "mpesa"
        ? "M-Pesa (payment instructions will follow after pharmacy acceptance)"
        : paymentMethod === "cash-on-delivery"
          ? "Cash on delivery"
          : "Cash on pickup";

    await sendReply(
      senderId,
      `Your pharmacy order has been placed successfully!

Order number: ${order.orderNumber}
Medicine: ${order.items[0].medicineName}
Quantity: ${selectedQuantity}
Total: KES ${order.totalAmount}
Fulfillment: ${fulfillmentMethod === "delivery" ? "Delivery" : "Pharmacy pickup"}
Payment: ${paymentLabel}

The pharmacy will review your order. You will receive further instructions when it has been accepted.

You can type MENU to access other services.`,
    );

    await resetSession();

    return order;
  } catch (error) {
    console.error("WhatsApp pharmacy order error:", {
      message: error.message,
      status: error.status,
    });

    if (error.status === 400 || error.status === 409) {
      await resetSession();

      return sendReply(
        senderId,
        `We couldn't place your order: ${error.message}

Please type 1 to start a new order.`,
      );
    }

    await releaseRecoveryLease();

    return sendReply(
      senderId,
      "We couldn't complete your order right now. Your order request has been preserved. Please try again shortly or contact support.",
    );
  }
};
