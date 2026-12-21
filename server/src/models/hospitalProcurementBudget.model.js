import mongoose from "mongoose";

const hospitalProcurementBudgetSchema = new mongoose.Schema(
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

    budgetName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    budgetType: {
      type: String,
      enum: ["monthly", "quarterly", "annual", "custom"],
      required: true,
    },

    allocatedAmount: {
      type: Number,
      required: true,
      min: 0.01,
    },

    reservedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    spentAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    currency: {
      type: String,
      default: "KES",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },

    approvalThreshold: {
      type: Number,
      default: 0,
      min: 0,
    },

    periodStart: {
      type: Date,
      required: true,
    },

    periodEnd: {
      type: Date,
      required: true,
    },

    status: {
      type: String,
      enum: ["active", "exhausted", "closed"],
      default: "active",
      index: true,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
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

hospitalProcurementBudgetSchema.index({
  hospital: 1,
  department: 1,
  status: 1,
  periodStart: 1,
  periodEnd: 1,
});

hospitalProcurementBudgetSchema.index({
  hospital: 1,
  createdAt: -1,
});

const HospitalProcurementBudget = mongoose.model(
  "HospitalProcurementBudget",
  hospitalProcurementBudgetSchema,
);

export default HospitalProcurementBudget;
