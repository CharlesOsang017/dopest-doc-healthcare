import mongoose from "mongoose";

const hospitalProcurementItemSchema = new mongoose.Schema(
  {
    medicine: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyMedicine",
      required: true,
    },
    medicineName: {
      type: String,
      required: true,
      trim: true,
    },
    genericName: {
      type: String,
      trim: true,
      default: "",
    },
    brandName: {
      type: String,
      trim: true,
      default: "",
    },
    strength: {
      type: String,
      trim: true,
      default: "",
    },
    dosageForm: {
      type: String,
      trim: true,
      default: "",
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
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
  },
  { _id: false },
);

const hospitalProcurementOrderSchema = new mongoose.Schema(
  {
    orderNumber: {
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
    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      required: true,
      index: true,
    },
    budget: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProcurementBudget",
      default: null,
      index: true,
    },
    budgetReservationStatus: {
      type: String,
      enum: ["reserved", "released", "spent"],
      default: "reserved",
      index: true,
    },
    items: {
      type: [hospitalProcurementItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "A procurement order must contain at least one item.",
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
      default: "KES",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "accepted",
        "rejected",
        "processing",
        "ready-for-dispatch",
        "dispatched",
        "delivered",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },
    approvalStatus: {
      type: String,
      enum: ["not-required", "pending", "approved", "rejected"],
      default: "not-required",
      index: true,
    },
    approvalRequired: {
      type: Boolean,
      default: false,
    },
    approvalThreshold: {
      type: Number,
      default: 0,
      min: 0,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvalNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    approvalRejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
    },
    paymentReference: {
      type: String,
      trim: true,
      default: "",
    },
    deliveryAddress: {
      recipientName: { type: String, trim: true, default: "" },
      phone: { type: String, trim: true, default: "" },
      street: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      county: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "Kenya" },
      deliveryInstructions: { type: String, trim: true, default: "" },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    dispatchedAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    trackingNumber: {
      type: String,
      trim: true,
      default: "",
    },
    courierName: {
      type: String,
      trim: true,
      default: "",
    },
    courierTrackingNumber: {
      type: String,
      trim: true,
      default: "",
    },
    trackingUrl: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true },
);

hospitalProcurementOrderSchema.index({
  hospital: 1,
  createdAt: -1,
});

hospitalProcurementOrderSchema.index({
  pharmacy: 1,
  status: 1,
  createdAt: -1,
});

hospitalProcurementOrderSchema.index({
  hospital: 1,
  approvalStatus: 1,
  createdAt: -1,
});

const HospitalProcurementOrder = mongoose.model(
  "HospitalProcurementOrder",
  hospitalProcurementOrderSchema,
);

export default HospitalProcurementOrder;
