import mongoose from "mongoose";

const pharmacyOrderItemSchema = new mongoose.Schema(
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
      maxlength: 200,
    },
    genericName: {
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
      validate: {
        validator: Number.isInteger,
        message: "Quantity must be a whole number.",
      },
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
    requiresPrescription: {
      type: Boolean,
      default: false,
    },
    prescription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Prescription",
      default: null,
    },
  },
  { _id: true },
);

const deliveryAddressSchema = new mongoose.Schema(
  {
    recipientName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30,
      default: "",
    },
    street: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    city: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    county: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    country: {
      type: String,
      trim: true,
      default: "Kenya",
    },
    deliveryInstructions: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { _id: false },
);

const pharmacyOrderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    // Identifies the channel through which the order was created.
    source: {
      type: String,
      enum: ["api", "whatsapp"],
      default: "api",
      required: true,
      index: true,
    },

    // Optional key used to prevent duplicate WhatsApp orders.
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
    },

    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      required: true,
      index: true,
    },

    items: {
      type: [pharmacyOrderItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "An order must contain at least one medicine.",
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
      enum: ["KES"],
    },

    fulfillmentMethod: {
      type: String,
      enum: ["delivery", "pickup"],
      required: true,
    },

    deliveryAddress: {
      type: deliveryAddressSchema,
      default: () => ({}),
    },

    status: {
      type: String,
      enum: [
        "pending",
        "accepted",
        "rejected",
        "processing",
        "ready-for-pickup",
        "out-for-delivery",
        "delivered",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },

    paymentMethod: {
      type: String,
      enum: [
        "mpesa",
        "card",
        "bank-transfer",
        "cash-on-delivery",
        "cash-on-pickup",
      ],
      default: null,
    },

    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
      index: true,
    },

    paymentReference: {
      type: String,
      trim: true,
      default: "",
    },

    paidAt: {
      type: Date,
      default: null,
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

    cancelledAt: {
      type: Date,
      default: null,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    deliveredAt: {
      type: Date,
      default: null,
    },

    assignedCourier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    courierAssignedAt: {
      type: Date,
      default: null,
    },

    courierAssignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    trackingNumber: {
      type: String,
      trim: true,
      default: null,
    },

    courierName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    courierTrackingNumber: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },

    trackingUrl: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true },
);

pharmacyOrderSchema.index({
  patient: 1,
  createdAt: -1,
});

pharmacyOrderSchema.index({
  pharmacy: 1,
  createdAt: -1,
});

pharmacyOrderSchema.index({
  pharmacy: 1,
  status: 1,
  createdAt: -1,
});

pharmacyOrderSchema.index({
  assignedCourier: 1,
  status: 1,
  createdAt: -1,
});

// Only orders with an idempotency key participate in this unique index.
pharmacyOrderSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" },
    },
  },
);

pharmacyOrderSchema.index(
  { trackingNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      trackingNumber: { $type: "string" },
    },
  },
);

const PharmacyOrder = mongoose.model("PharmacyOrder", pharmacyOrderSchema);

export default PharmacyOrder;
