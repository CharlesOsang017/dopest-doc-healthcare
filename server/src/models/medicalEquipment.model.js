import mongoose from "mongoose";

const medicalEquipmentSchema = new mongoose.Schema(
  {
    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SupplierProfile",
      required: true,
      index: true,
    },

    equipmentName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    category: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
      index: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 3000,
    },

    brand: {
      type: String,
      trim: true,
      default: "",
      maxlength: 150,
    },

    modelNumber: {
      type: String,
      trim: true,
      default: "",
      maxlength: 150,
    },

    manufacturer: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },

    specifications: {
      type: Map,
      of: String,
      default: {},
    },

    condition: {
      type: String,
      enum: ["new", "refurbished", "used"],
      default: "new",
    },

    price: {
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

    stockQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    warrantyMonths: {
      type: Number,
      min: 0,
      default: 0,
    },

    requiresInstallation: {
      type: Boolean,
      default: false,
    },

    installationCost: {
      type: Number,
      min: 0,
      default: 0,
    },

    image: {
      type: String,
      default: "",
    },

    imagePublicId: {
      type: String,
      default: "",
    },

    productImages: {
      type: [String],
      default: [],
    },

    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
    },

    isApproved: {
      type: Boolean,
      default: false,
      index: true,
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
  },
  {
    timestamps: true,
  },
);

medicalEquipmentSchema.index({
  supplier: 1,
  equipmentName: 1,
  modelNumber: 1,
});

medicalEquipmentSchema.index({
  category: 1,
  isAvailable: 1,
  isApproved: 1,
});

medicalEquipmentSchema.index({
  equipmentName: "text",
  brand: "text",
  manufacturer: "text",
  description: "text",
});

const MedicalEquipment = mongoose.model(
  "MedicalEquipment",
  medicalEquipmentSchema,
);

export default MedicalEquipment;
