import mongoose from "mongoose";

const doctorProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    specialization: {
      type: String,
      required: true,
      trim: true,
    },

    qualifications: {
      type: [String],
      required: true,
      validate: {
        validator: (value) => value.length > 0,
        message: "At least one qualification is required.",
      },
    },

    licenseNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },

    licenseVerificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
    },

    licenseVerifiedAt: {
      type: Date,
      default: null,
    },

    licenseVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    licenseRejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    yearsOfExperience: {
      type: Number,
      min: 0,
      max: 80,
      default: 0,
    },

    consultationFee: {
      type: Number,
      min: 0,
      default: 0,
    },

    bio: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    languages: {
      type: [String],
      default: ["English"],
    },

    profilePhoto: {
      type: String,
      default: "",
    },

    profilePhotoPublicId: {
      type: String,
      default: "",
    },

    // Doctor's primary practice address.
    address: {
      street: {
        type: String,
        trim: true,
        maxlength: 200,
        default: "",
      },
      city: {
        type: String,
        trim: true,
        maxlength: 100,
        default: "",
      },
      county: {
        type: String,
        trim: true,
        maxlength: 100,
        default: "",
      },
      country: {
        type: String,
        trim: true,
        maxlength: 100,
        default: "Kenya",
      },
    },

    // GeoJSON coordinates: [longitude, latitude].
    location: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
        validate: {
          validator: (value) =>
            value.length === 2 &&
            Number.isFinite(value[0]) &&
            Number.isFinite(value[1]) &&
            value[0] >= -180 &&
            value[0] <= 180 &&
            value[1] >= -90 &&
            value[1] <= 90,
          message:
            "Location coordinates must contain valid longitude and latitude.",
        },
      },
    },

    profileCompleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

// Geospatial index for nearby-doctor searches.
doctorProfileSchema.index({ location: "2dsphere" });

const DoctorProfile = mongoose.model("DoctorProfile", doctorProfileSchema);

export default DoctorProfile;
