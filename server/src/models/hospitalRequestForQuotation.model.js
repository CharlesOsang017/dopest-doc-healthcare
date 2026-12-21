import mongoose from "mongoose";

const quotationRequestItemSchema = new mongoose.Schema(
  {
    medicine: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyMedicine",
      default: null,
    },

    medicineName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    genericName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },

    brandName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },

    strength: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    dosageForm: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    manufacturer: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },

    packSize: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    specifications: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
  },
  { _id: true },
);

const hospitalRequestForQuotationSchema = new mongoose.Schema(
  {
    rfqNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },

    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalDepartment",
      default: null,
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
    },

    items: {
      type: [quotationRequestItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "An RFQ must contain at least one item.",
      },
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "KES",
    },

    deliveryAddress: {
      street: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      county: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "Kenya" },
      instructions: { type: String, trim: true, default: "" },
    },

    deliveryDeadline: {
      type: Date,
      default: null,
    },

    closingAt: {
      type: Date,
      required: true,
      index: true,
    },

    isOpenInvitation: {
      type: Boolean,
      default: true,
    },

    invitedSuppliers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SupplierProfile",
      },
    ],

    invitedPharmacies: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ChemistProfile",
      },
    ],

    status: {
      type: String,
      enum: ["draft", "published", "closed", "awarded", "cancelled"],
      default: "draft",
      index: true,
    },

    awardedQuotation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalSupplierQuotation",
      default: null,
    },

    awardedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },

    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true },
);

hospitalRequestForQuotationSchema.index({
  hospital: 1,
  createdAt: -1,
});

hospitalRequestForQuotationSchema.index({
  status: 1,
  closingAt: 1,
});

hospitalRequestForQuotationSchema.index({ rfqNumber: 1 }, { unique: true });

const HospitalRequestForQuotation = mongoose.model(
  "HospitalRequestForQuotation",
  hospitalRequestForQuotationSchema,
);

export default HospitalRequestForQuotation;
