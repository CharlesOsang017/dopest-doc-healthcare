import mongoose from "mongoose";

const homeCareServiceSchema = new mongoose.Schema(
  {
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    category: {
      type: String,
      enum: [
        "nursing",
        "doctor-consultation",
        "physiotherapy",
        "elderly-care",
        "wound-care",
        "laboratory",
        "other",
      ],
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: "KES",
      uppercase: true,
      trim: true,
    },
    serviceRadiusKm: {
      type: Number,
      default: 20,
      min: 1,
      max: 500,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { timestamps: true },
);

homeCareServiceSchema.index({ category: 1, isActive: 1 });

const HomeCareService = mongoose.model(
  "HomeCareService",
  homeCareServiceSchema,
);

export default HomeCareService;
