import mongoose from "mongoose";

const laboratoryTestSchema = new mongoose.Schema(
  {
    laboratory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LaboratoryProfile",
      required: true,
      index: true,
    },

    testName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    category: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "General",
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    preparationInstructions: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    sampleType: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    estimatedTurnaround: {
      type: String,
      trim: true,
      maxlength: 100,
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

laboratoryTestSchema.index({ laboratory: 1, testName: 1 }, { unique: true });

laboratoryTestSchema.index({
  laboratory: 1,
  category: 1,
  isAvailable: 1,
});

const LaboratoryTest = mongoose.model("LaboratoryTest", laboratoryTestSchema);

export default LaboratoryTest;
