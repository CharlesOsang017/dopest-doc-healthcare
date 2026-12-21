import mongoose from "mongoose";

const hospitalInventorySchema = new mongoose.Schema(
  {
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

    itemName: {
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
      maxlength: 150,
    },

    category: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    sku: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
      maxlength: 100,
    },

    unit: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },

    quantityOnHand: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    lowStockThreshold: {
      type: Number,
      required: true,
      min: 0,
      default: 10,
    },

    reorderQuantity: {
      type: Number,
      required: true,
      min: 1,
      default: 20,
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },

    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

hospitalInventorySchema.index({
  hospital: 1,
  department: 1,
  isActive: 1,
});

hospitalInventorySchema.index(
  { hospital: 1, department: 1, sku: 1 },
  {
    unique: true,
    partialFilterExpression: { sku: { $gt: "" } },
  },
);

const HospitalInventory = mongoose.model(
  "HospitalInventory",
  hospitalInventorySchema,
);

export default HospitalInventory;
