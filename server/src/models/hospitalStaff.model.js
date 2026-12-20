import mongoose from "mongoose";

const hospitalStaffSchema = new mongoose.Schema(
  {
    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalProfile",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    jobTitle: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    staffNumber: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 50,
      default: "",
    },
    employmentStatus: {
      type: String,
      enum: ["active", "suspended", "terminated"],
      default: "active",
    },
    employmentType: {
      type: String,
      enum: ["permanent", "contract", "temporary", "part-time"],
      default: "permanent",
    },
    hiredAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

hospitalStaffSchema.index({ hospital: 1, user: 1 }, { unique: true });

hospitalStaffSchema.index(
  { hospital: 1, staffNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      staffNumber: { $type: "string", $gt: "" },
    },
  },
);

const HospitalStaff = mongoose.model("HospitalStaff", hospitalStaffSchema);

export default HospitalStaff;
