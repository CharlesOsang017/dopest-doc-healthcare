import mongoose from "mongoose";

const pharmacyInventoryMovementSchema = new mongoose.Schema(
  {
    pharmacy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChemistProfile",
      required: true,
      index: true,
    },

    medicine: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PharmacyMedicine",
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
      enum: [
        "stock-in",
        "stock-out",
        "adjustment",
        "sale",
        "return",
        "expired",
        "damaged",
      ],
      required: true,
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    previousStock: {
      type: Number,
      required: true,
      min: 0,
    },

    newStock: {
      type: Number,
      required: true,
      min: 0,
    },

    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    reference: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
  },
  {
    timestamps: true,
  },
);

pharmacyInventoryMovementSchema.index({
  pharmacy: 1,
  createdAt: -1,
});

pharmacyInventoryMovementSchema.index({
  medicine: 1,
  createdAt: -1,
});

const PharmacyInventoryMovement = mongoose.model(
  "PharmacyInventoryMovement",
  pharmacyInventoryMovementSchema,
);

export default PharmacyInventoryMovement;
