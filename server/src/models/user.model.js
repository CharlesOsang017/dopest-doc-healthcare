import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 5,
      maxlength: 200,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 8,
      select: false,
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    whatsappAccount: {
      userId: {
        type: String,
        trim: true,
        default: null,
      },
      linkedAt: {
        type: Date,
        default: null,
      },
      isVerified: {
        type: Boolean,
        default: false,
      },
    },
    role: {
      type: String,
      enum: [
        "patient",
        "doctor",
        "hospital",
        "staff",
        "supplier",
        "chemist",
        "admin",
        "laboratory",
        "courier",
      ],
      default: "patient",
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

userSchema.index(
  { "whatsappAccount.userId": 1 },
  {
    unique: true,
    partialFilterExpression: {
      "whatsappAccount.userId": { $type: "string" },
    },
  },
);

const User = mongoose.model("User", userSchema);

export default User;
