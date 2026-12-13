import EmergencyAvailability from "../models/emergencyAvailability.model.js";
import DoctorProfile from "../models/doctorProfile.model.js";
import { emergencyAvailabilitySchema } from "../schemas.js";

export const updateEmergencyAvailability = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can manage emergency availability.",
      });
    }

    const validation = emergencyAvailabilitySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency availability data.",
        errors: validation.error.issues,
      });
    }

    const doctorProfile = await DoctorProfile.findOne({
      user: req.user._id,
      licenseVerificationStatus: "verified",
    });

    if (!doctorProfile && validation.data.isAvailable) {
      return res.status(403).json({
        success: false,
        message:
          "Your professional license must be verified before enabling emergency availability.",
      });
    }

    const updateData = {
      ...validation.data,
    };

    if (validation.data.isAvailable) {
      updateData.lastActivatedAt = new Date();
    }

    const availability = await EmergencyAvailability.findOneAndUpdate(
      { doctor: req.user._id },
      { $set: updateData },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );

    return res.status(200).json({
      success: true,
      message: validation.data.isAvailable
        ? "Emergency availability enabled successfully."
        : "Emergency availability disabled successfully.",
      availability,
    });
  } catch (error) {
    console.error("Update emergency availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while updating emergency availability.",
    });
  }
};

export const getMyEmergencyAvailability = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can view their emergency availability.",
      });
    }

    const availability = await EmergencyAvailability.findOne({
      doctor: req.user._id,
    });

    return res.status(200).json({
      success: true,
      availability: availability || {
        isAvailable: false,
        serviceRadiusKm: 20,
        location: {
          address: "",
          city: "",
          county: "",
          country: "Kenya",
          coordinates: {
            latitude: null,
            longitude: null,
          },
        },
      },
    });
  } catch (error) {
    console.error("Get emergency availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving emergency availability.",
    });
  }
};
