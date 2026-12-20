import mongoose from "mongoose";

const hospitalProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    hospitalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    registrationNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },

    hospitalType: {
      type: String,
      enum: ["public", "private", "faith-based", "ngo", "specialized", "other"],
      required: true,
    },

    contactPerson: {
      type: String,
      required: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    address: {
      street: { type: String, required: true, trim: true },
      city: { type: String, required: true, trim: true },
      county: { type: String, required: true, trim: true },
      country: { type: String, default: "Kenya", trim: true },
    },

    licenseVerificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
    },

    licenseVerifiedAt: {
      type: Date,
      default: null,
    },

    licenseVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    licenseRejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    website: {
      type: String,
      trim: true,
      default: "",
    },

    logo: {
      type: String,
      default: "",
    },

    logoPublicId: {
      type: String,
      default: "",
    },

    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    profileCompleted: {
      type: Boolean,
      default: false,
    },

    isAcceptingOrders: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

hospitalProfileSchema.index({ user: 1 }, { unique: true });
hospitalProfileSchema.index({ registrationNumber: 1 }, { unique: true });
hospitalProfileSchema.index({ licenseVerificationStatus: 1 });

const HospitalProfile = mongoose.model(
  "HospitalProfile",
  hospitalProfileSchema,
);

export default HospitalProfile;
