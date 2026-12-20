import HospitalProfile from "../models/hospitalProfile.model.js";
import {
  createHospitalProfileSchema,
  updateHospitalProfileSchema,
  rejectionSchema,
} from "../schemas.js";

const isHospital = (req, res) => {
  if (req.user.role !== "hospital") {
    res.status(403).json({
      success: false,
      message: "Only hospital accounts can access this resource.",
    });
    return false;
  }

  return true;
};

const handleDuplicateError = (error, res) => {
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0];

    return res.status(409).json({
      success: false,
      message:
        field === "registrationNumber"
          ? "A hospital with this registration number already exists."
          : "A hospital profile with this information already exists.",
    });
  }

  return null;
};

export const createHospitalProfile = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const validation = createHospitalProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital profile information.",
        errors: validation.error.flatten(),
      });
    }

    const existingProfile = await HospitalProfile.findOne({
      user: req.user._id,
    });

    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: "Your hospital profile already exists.",
      });
    }

    const hospitalProfile = await HospitalProfile.create({
      ...validation.data,
      user: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Hospital profile created successfully.",
      data: hospitalProfile,
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateError(error, res);
    if (duplicateResponse) return duplicateResponse;

    console.error("Create hospital profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create hospital profile.",
    });
  }
};

export const getMyHospitalProfile = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const hospitalProfile = await HospitalProfile.findOne({
      user: req.user._id,
    }).populate("user", "name email phone role");

    if (!hospitalProfile) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: hospitalProfile,
    });
  } catch (error) {
    console.error("Get hospital profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve hospital profile.",
    });
  }
};

export const updateHospitalProfile = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const validation = updateHospitalProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital profile information.",
        errors: validation.error.flatten(),
      });
    }

    const hospitalProfile = await HospitalProfile.findOne({
      user: req.user._id,
    });

    if (!hospitalProfile) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found. Create your profile first.",
      });
    }

    const updates = validation.data;

    Object.entries(updates).forEach(([key, value]) => {
      if (key === "address") {
        hospitalProfile.address = {
          ...hospitalProfile.address.toObject(),
          ...value,
        };
      } else {
        hospitalProfile[key] = value;
      }
    });

    const updatedProfile = await hospitalProfile.save();

    return res.status(200).json({
      success: true,
      message: "Hospital profile updated successfully.",
      data: updatedProfile,
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateError(error, res);
    if (duplicateResponse) return duplicateResponse;

    console.error("Update hospital profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update hospital profile.",
    });
  }
};

export const approveHospitalLicense = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can verify hospital licenses.",
      });
    }

    const profile = await HospitalProfile.findById(req.params.profileId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    profile.licenseVerificationStatus = "verified";
    profile.licenseVerifiedAt = new Date();
    profile.licenseVerifiedBy = req.user._id;
    profile.licenseRejectionReason = "";

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Hospital license verified successfully.",
      profile,
    });
  } catch (error) {
    console.error("Hospital license approval error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while verifying the hospital license.",
    });
  }
};

export const rejectHospitalLicense = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can reject hospital licenses.",
      });
    }

    const validation = rejectionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid rejection reason.",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const profile = await HospitalProfile.findById(req.params.profileId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    profile.licenseVerificationStatus = "rejected";
    profile.licenseVerifiedAt = null;
    profile.licenseVerifiedBy = null;
    profile.licenseRejectionReason = validation.data.reason;

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Hospital license rejected successfully.",
      profile,
    });
  } catch (error) {
    console.error("Hospital license rejection error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while rejecting the hospital license.",
    });
  }
};

export const getPendingHospitalLicenses = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending hospital licenses.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    const [profiles, total] = await Promise.all([
      HospitalProfile.find({
        licenseVerificationStatus: "pending",
      })
        .populate("user", "name email phone")
        .select(
          "user hospitalName registrationNumber hospitalType contactPerson phone email address licenseVerificationStatus createdAt",
        )
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit),

      HospitalProfile.countDocuments({
        licenseVerificationStatus: "pending",
      }),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      profiles,
    });
  } catch (error) {
    console.error("Pending hospital licenses error:", error);

    return res.status(500).json({
      success: false,
      message:
        "Something went wrong while retrieving pending hospital licenses.",
    });
  }
};

export const getHospitalLicenseStatus = async (req, res) => {
  try {
    if (req.user.role !== "hospital") {
      return res.status(403).json({
        success: false,
        message: "Only hospitals can view their license status.",
      });
    }

    const profile = await HospitalProfile.findOne({
      user: req.user._id,
    }).select(
      "hospitalName registrationNumber licenseVerificationStatus licenseVerifiedAt licenseRejectionReason",
    );

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      license: {
        hospitalName: profile.hospitalName,
        registrationNumber: profile.registrationNumber,
        status: profile.licenseVerificationStatus,
        verifiedAt: profile.licenseVerifiedAt,
        rejectionReason: profile.licenseRejectionReason,
      },
    });
  } catch (error) {
    console.error("Hospital license status error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving hospital license status.",
    });
  }
};
