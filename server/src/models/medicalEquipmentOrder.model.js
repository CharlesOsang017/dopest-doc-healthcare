import mongoose from "mongoose";

const medicalEquipmentOrderItemSchema = new mongoose.Schema(
  {
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MedicalEquipment",
      required: true,
    },

    equipmentName: {
      type: String,
      required: true,
      trim: true,
    },

    brand: {
      type: String,
      default: "",
      trim: true,
    },

    modelNumber: {
      type: String,
      default: "",
      trim: true,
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

    installationRequired: {
      type: Boolean,
      default: false,
    },

    installationCost: {
      type: Number,
      default: 0,
      min: 0,
    },

    lineTotal: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false },
);

const medicalEquipmentOrderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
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

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SupplierProfile",
      required: true,
      index: true,
    },

    budget: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProcurementBudget",
      default: null,
    },

    budgetReservationStatus: {
      type: String,
      enum: ["reserved", "released", "spent"],
      default: "reserved",
    },

    stockReservationStatus: {
      type: String,
      enum: ["reserved", "restored"],
      default: "reserved",
      index: true,
    },

    items: {
      type: [medicalEquipmentOrderItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: "An equipment order must contain at least one item.",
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
      trim: true,
      default: "KES",
      maxlength: 3,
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
      default: "",
      maxlength: 1000,
    },

    approvalRejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
      index: true,
    },

    deliveryAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },

    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    cancellationReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    trackingNumber: {
      type: String,
      trim: true,
      default: "",
    },

    trackingNotes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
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

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

medicalEquipmentOrderSchema.index({
  hospital: 1,
  createdAt: -1,
});

medicalEquipmentOrderSchema.index({
  supplier: 1,
  status: 1,
  createdAt: -1,
});

medicalEquipmentOrderSchema.index({
  hospital: 1,
  approvalStatus: 1,
  createdAt: -1,
});

medicalEquipmentOrderSchema.index({
  hospital: 1,
  department: 1,
  status: 1,
});

const MedicalEquipmentOrder = mongoose.model(
  "MedicalEquipmentOrder",
  medicalEquipmentOrderSchema,
);

export default MedicalEquipmentOrder;
