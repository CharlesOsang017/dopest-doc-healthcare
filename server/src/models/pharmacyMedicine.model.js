import mongoose from "mongoose";

const pharmacyMedicineSchema = new mongoose.Schema(
  {
    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      required: true,
      index: true,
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

    category: {
      type: String,
      trim: true,
      default: "General",
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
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

    packSize: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Medicine price must be a whole number of Kenyan shillings.",
      },
    },

    stockQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    lowStockThreshold: {
      type: Number,
      min: 0,
      default: 10,
    },

    reorderQuantity: {
      type: Number,
      min: 1,
      default: 20,
    },

    autoReorderEnabled: {
      type: Boolean,
      default: true,
    },
    requiresPrescription: {
      type: Boolean,
      default: false,
    },

    manufacturer: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },

    expiryDate: {
      type: Date,
      default: null,
    },

    image: {
      type: String,
      default: "",
    },

    imagePublicId: {
      type: String,
      default: "",
    },

    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

pharmacyMedicineSchema.index(
  { pharmacy: 1, medicineName: 1, strength: 1, dosageForm: 1 },
  { unique: true },
);

pharmacyMedicineSchema.index({
  pharmacy: 1,
  category: 1,
  isAvailable: 1,
});

pharmacyMedicineSchema.index({
  medicineName: "text",
  genericName: "text",
  brandName: "text",
});

const PharmacyMedicine = mongoose.model(
  "PharmacyMedicine",
  pharmacyMedicineSchema,
);

export default PharmacyMedicine;
