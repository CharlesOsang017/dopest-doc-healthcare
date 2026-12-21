import mongoose from "mongoose";

const supplierProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    businessName: {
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
      maxlength: 100,
    },

    taxIdentificationNumber: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    contactPerson: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 30,
    },

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 150,
    },

    address: {
      street: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      county: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "Kenya" },
    },

    productCategories: {
      type: [String],
      default: [],
    },

    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    website: {
      type: String,
      trim: true,
      default: "",
    },

    licenseNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
      maxlength: 100,
    },

    verificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
      index: true,
    },

    verifiedAt: {
      type: Date,
      default: null,
    },

    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    verificationNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    isAcceptingQuotations: {
      type: Boolean,
      default: true,
    },

    profileCompleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

supplierProfileSchema.index({ user: 1 }, { unique: true });
supplierProfileSchema.index({ registrationNumber: 1 }, { unique: true });
supplierProfileSchema.index({
  verificationStatus: 1,
  isAcceptingQuotations: 1,
});

const SupplierProfile = mongoose.model(
  "SupplierProfile",
  supplierProfileSchema,
);

export default SupplierProfile;
