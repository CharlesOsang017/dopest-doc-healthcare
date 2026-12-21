import mongoose from "mongoose";

const hospitalInventoryMovementSchema = new mongoose.Schema(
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
    },

    inventoryItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalInventory",
      required: true,
      index: true,
    },

    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    movementType: {
      type: String,
      enum: ["stock-in", "stock-out", "adjustment", "expired", "damaged"],
      required: true,
    },

    quantity: {
      type: Number,
      required: true,
      min: 0.01,
    },

    previousQuantity: {
      type: Number,
      required: true,
      min: 0,
    },

    newQuantity: {
      type: Number,
      required: true,
      min: 0,
    },

    reason: {
      type: String,
      trim: true,
      required: true,
      maxlength: 1000,
    },

    reference: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    referenceModel: {
      type: String,
      enum: ["HospitalProcurementOrder", null],
      default: null,
    },
  },
  { timestamps: true },
);

hospitalInventoryMovementSchema.index({
  hospital: 1,
  createdAt: -1,
});

hospitalInventoryMovementSchema.index({
  inventoryItem: 1,
  createdAt: -1,
});

const HospitalInventoryMovement = mongoose.model(
  "HospitalInventoryMovement",
  hospitalInventoryMovementSchema,
);

export default HospitalInventoryMovement;
