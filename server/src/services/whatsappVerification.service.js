import crypto from "crypto";
import User from "../models/user.model.js";
import WhatsAppVerification from "../models/whatsappVerification.model.js";
import { sendSms } from "./sms.service.js";
import { requestWhatsAppVerificationSchema } from "../schemas.js";

const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

const normalizePhone = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");

  if (digits.startsWith("254")) {
    return `+${digits}`;
  }

  if (digits.startsWith("0")) {
    return `+254${digits.slice(1)}`;
  }

  return `+254${digits}`;
};

const hashOtp = (whatsappUserId, otp) =>
  crypto
    .createHmac("sha256", process.env.JWT_SECRET)
    .update(`${whatsappUserId}:${otp}`)
    .digest("hex");

const safeCompare = (first, second) => {
  const firstBuffer = Buffer.from(first, "hex");
  const secondBuffer = Buffer.from(second, "hex");

  return (
    firstBuffer.length === secondBuffer.length &&
    crypto.timingSafeEqual(firstBuffer, secondBuffer)
  );
};

const deleteVerification = async (verificationId) => {
  await WhatsAppVerification.deleteOne({ _id: verificationId });
};

export const requestWhatsAppOtp = async (whatsappUserId, phoneInput) => {
  if (!whatsappUserId) {
    throw new Error("WhatsApp user identification is required.");
  }

  const validation = requestWhatsAppVerificationSchema.safeParse({
    phone: phoneInput,
  });

  if (!validation.success) {
    return {
      success: false,
      message: "Please enter a valid Kenyan phone number, e.g. 0712345678.",
    };
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured.");
  }

  const normalizedPhone = validation.data.phone;

  const existingVerification = await WhatsAppVerification.findOne({
    whatsappUserId,
    verified: false,
  });

  if (
    existingVerification &&
    Date.now() - existingVerification.createdAt.getTime() <
      OTP_RESEND_SECONDS * 1000
  ) {
    return {
      success: false,
      message: "Please wait one minute before requesting another OTP.",
    };
  }

  const users = await User.find({
    role: "patient",
    isActive: true,
    phone: {
      $in: [
        normalizedPhone,
        normalizedPhone.replace("+", ""),
        `0${normalizedPhone.slice(4)}`,
        normalizedPhone.slice(1),
      ],
    },
  }).select("_id phone whatsappAccount");

  if (users.length !== 1) {
    return {
      success: false,
      message:
        "We couldn't verify that phone number. Please check the number registered on your Dopest Doc patient account or contact support.",
    };
  }

  const user = users[0];

  if (user.whatsappAccount?.isVerified) {
    if (user.whatsappAccount.userId === whatsappUserId) {
      return {
        success: true,
        message:
          "Your WhatsApp account is already linked to your patient account.",
        alreadyLinked: true,
      };
    }

    return {
      success: false,
      message:
        "This patient account is already linked to another WhatsApp account. Please contact support.",
    };
  }

  const linkedWhatsAppUser = await User.findOne({
    "whatsappAccount.userId": whatsappUserId,
    "whatsappAccount.isVerified": true,
  });

  if (linkedWhatsAppUser) {
    return {
      success: false,
      message: "This WhatsApp account is already linked to a patient account.",
    };
  }

  const otp = crypto.randomInt(100000, 1000000).toString();

  await WhatsAppVerification.deleteMany({ whatsappUserId });

  let verification;

  try {
    verification = await WhatsAppVerification.create({
      user: user._id,
      whatsappUserId,
      otpHash: hashOtp(whatsappUserId, otp),
      expiresAt: new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000),
      attempts: 0,
      verified: false,
    });
  } catch (error) {
    if (error.code === 11000) {
      return {
        success: false,
        message:
          "A verification request is already being processed. Please wait before trying again.",
      };
    }

    throw error;
  }

  try {
    await sendSms(
      normalizePhone(user.phone),
      `Your Dopest Doc WhatsApp verification code is ${otp}. It expires in 5 minutes. Do not share this code with anyone.`,
    );
  } catch (error) {
    await deleteVerification(verification._id);
    throw error;
  }

  return {
    success: true,
    message:
      "We've sent a verification code by SMS to the phone number registered on your patient account. Enter the 6-digit code here. It expires in 5 minutes.",
  };
};

export const verifyWhatsAppOtp = async (whatsappUserId, otpInput) => {
  if (!whatsappUserId) {
    throw new Error("WhatsApp user identification is required.");
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured.");
  }

  const otp = String(otpInput || "").trim();

  if (!/^\d{6}$/.test(otp)) {
    return {
      success: false,
      message: "Please enter the 6-digit verification code.",
    };
  }

  const now = new Date();

  const verification = await WhatsAppVerification.findOneAndUpdate(
    {
      whatsappUserId,
      verified: false,
      expiresAt: { $gt: now },
      attempts: { $lt: MAX_OTP_ATTEMPTS },
    },
    {
      $inc: { attempts: 1 },
    },
    {
      new: true,
    },
  ).select("+otpHash");

  if (!verification) {
    const existingVerification = await WhatsAppVerification.findOne({
      whatsappUserId,
      verified: false,
    });

    if (!existingVerification) {
      return {
        success: false,
        message:
          "No active verification request was found. Please start again by sending your registered phone number.",
      };
    }

    if (existingVerification.expiresAt <= now) {
      await deleteVerification(existingVerification._id);

      return {
        success: false,
        message:
          "Your verification code has expired. Please request a new one.",
      };
    }

    if (existingVerification.attempts >= MAX_OTP_ATTEMPTS) {
      await deleteVerification(existingVerification._id);

      return {
        success: false,
        message:
          "Too many incorrect attempts. Please request a new verification code.",
      };
    }

    return {
      success: false,
      message:
        "Your verification request could not be processed. Please try again.",
    };
  }

  const submittedHash = hashOtp(whatsappUserId, otp);
  const isValid = safeCompare(verification.otpHash, submittedHash);

  if (!isValid) {
    const attemptsRemaining = MAX_OTP_ATTEMPTS - verification.attempts;

    if (attemptsRemaining <= 0) {
      await deleteVerification(verification._id);

      return {
        success: false,
        message:
          "Too many incorrect attempts. Please request a new verification code.",
      };
    }

    return {
      success: false,
      message: `Incorrect verification code. You have ${attemptsRemaining} attempts remaining.`,
    };
  }

  // Atomically claim this verification so another simultaneous
  // correct OTP submission cannot process the same request.
  const claimedVerification = await WhatsAppVerification.findOneAndUpdate(
    {
      _id: verification._id,
      whatsappUserId,
      verified: false,
      attempts: verification.attempts,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: { verified: true },
    },
    {
      new: true,
    },
  );

  if (!claimedVerification) {
    return {
      success: false,
      message:
        "This verification request has already been processed or has expired. Please start again if necessary.",
    };
  }

  const user = await User.findById(claimedVerification.user);

  if (!user || user.role !== "patient" || !user.isActive) {
    await deleteVerification(claimedVerification._id);

    return {
      success: false,
      message:
        "Your patient account could not be verified. Please contact support.",
    };
  }

  if (user.whatsappAccount?.isVerified) {
    await deleteVerification(claimedVerification._id);

    return {
      success: false,
      message: "Your patient account is already linked to a WhatsApp account.",
    };
  }

  const existingLink = await User.findOne({
    "whatsappAccount.userId": whatsappUserId,
    "whatsappAccount.isVerified": true,
    _id: { $ne: user._id },
  });

  if (existingLink) {
    await deleteVerification(claimedVerification._id);

    return {
      success: false,
      message:
        "This WhatsApp account is already linked to another patient account.",
    };
  }

  user.whatsappAccount = {
    userId: whatsappUserId,
    linkedAt: new Date(),
    isVerified: true,
  };

  try {
    await user.save();
  } catch (error) {
    await deleteVerification(claimedVerification._id);
    throw error;
  }

  await deleteVerification(claimedVerification._id);

  return {
    success: true,
    message:
      "Your WhatsApp account has been successfully linked to your Dopest Doc patient account. You can now access supported patient services securely.",
    linked: true,
  };
};
