import mongoose from "mongoose";

const supplierQuotationItemSchema = new mongoose.Schema(
  {
    rfqItem: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },

    medicineName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    availableQuantity: {
      type: Number,
      required: true,
      min: 0,
    },

    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },

    brandName: {
      type: String,
      trim: true,
      default: "",
    },

    manufacturer: {
      type: String,
      trim: true,
      default: "",
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { _id: false },
);

const hospitalSupplierQuotationSchema = new mongoose.Schema(
  {
    quotationNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    rfq: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalRequestForQuotation",
      required: true,
      index: true,
    },

    providerType: {
      type: String,
      enum: ["supplier", "pharmacy"],
      required: true,
    },

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SupplierProfile",
      default: null,
    },

    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      default: null,
    },

    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    items: {
      type: [supplierQuotationItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "A quotation must contain at least one item.",
      },
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },

    deliveryFee: {
      type: Number,
      default: 0,
      min: 0,
    },

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      uppercase: true,
      default: "KES",
    },

    estimatedDeliveryDate: {
      type: Date,
      default: null,
    },

    validUntil: {
      type: Date,
      required: true,
    },

    paymentTerms: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    deliveryTerms: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    status: {
      type: String,
      enum: [
        "submitted",
        "shortlisted",
        "awarded",
        "rejected",
        "withdrawn",
        "expired",
      ],
      default: "submitted",
      index: true,
    },

    submittedAt: {
      type: Date,
      default: Date.now,
    },

    awardedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true },
);

hospitalSupplierQuotationSchema.index(
  { rfq: 1, supplier: 1 },
  {
    unique: true,
    partialFilterExpression: { supplier: { $type: "objectId" } },
  },
);

hospitalSupplierQuotationSchema.index(
  { rfq: 1, pharmacy: 1 },
  {
    unique: true,
    partialFilterExpression: { pharmacy: { $type: "objectId" } },
  },
);

hospitalSupplierQuotationSchema.index({
  rfq: 1,
  status: 1,
  totalAmount: 1,
});

const HospitalSupplierQuotation = mongoose.model(
  "HospitalSupplierQuotation",
  hospitalSupplierQuotationSchema,
);

export default HospitalSupplierQuotation;
