import mongoose from "mongoose";
import { createChemistProfileSchema, validationSchema } from "../schemas.js";
import ChemistProfile from "../models/chemistProfile.model.js";

const updateChemistProfileSchema = createChemistProfileSchema.partial();

const calculateProfileCompletion = (profile) => {
  const requiredFields = [
    profile.pharmacyName,
    profile.licenseNumber,
    profile.contactPerson,
    profile.phone,
  ];

  return requiredFields.every(
    (field) => typeof field === "string" && field.trim().length > 0,
  );
};

export const createChemistProfile = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can create pharmacy profiles.",
      });
    }

    const validation = createChemistProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy profile information.",
        errors: validation.error.flatten(),
      });
    }

    const existingProfile = await ChemistProfile.findOne({
      user: req.user._id,
    });

    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: "A pharmacy profile already exists for this account.",
      });
    }

    const profileData = validation.data;

    const profile = await ChemistProfile.create({
      user: req.user._id,
      ...profileData,
      licenseNumber: profileData.licenseNumber.toUpperCase(),
      profileCompleted: calculateProfileCompletion(profileData),
    });

    return res.status(201).json({
      success: true,
      message: "Pharmacy profile created successfully.",
      profile,
    });
  } catch (error) {
    console.error("Create chemist profile error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This pharmacy license number is already registered.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create pharmacy profile.",
    });
  }
};

export const getMyChemistProfile = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can view pharmacy profiles.",
      });
    }

    const profile = await ChemistProfile.findOne({
      user: req.user._id,
    }).populate("user", "name email phone");

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      profile,
    });
  } catch (error) {
    console.error("Get chemist profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy profile.",
    });
  }
};

export const updateChemistProfile = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can update pharmacy profiles.",
      });
    }

    const validation = updateChemistProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy profile information.",
        errors: validation.error.flatten(),
      });
    }

    const updates = validation.data;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const profile = await ChemistProfile.findOne({
      user: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy profile not found.",
      });
    }

    if (updates.address) {
      updates.address = {
        ...profile.address.toObject(),
        ...updates.address,
      };
    }

    if (updates.licenseNumber) {
      updates.licenseNumber = updates.licenseNumber.toUpperCase();

      if (updates.licenseNumber !== profile.licenseNumber) {
        profile.isVerified = false;
        profile.verifiedAt = null;
        profile.verifiedBy = null;
        profile.verificationNotes = "";
      }
    }

    Object.assign(profile, updates);

    profile.profileCompleted = calculateProfileCompletion(profile);

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Pharmacy profile updated successfully.",
      profile,
    });
  } catch (error) {
    console.error("Update chemist profile error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This pharmacy license number is already registered.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update pharmacy profile.",
    });
  }
};

export const getPendingChemists = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending pharmacies.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = { isVerified: false };

    const [profiles, total] = await Promise.all([
      ChemistProfile.find(filter)
        .populate("user", "name email phone isActive")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      ChemistProfile.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      profiles,
    });
  } catch (error) {
    console.error("Get pending chemists error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending pharmacies.",
    });
  }
};

export const updateChemistVerification = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can update pharmacy verification.",
      });
    }

    const { chemistId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(chemistId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy ID.",
      });
    }

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pharmacy verification information.",
        errors: validation.error.flatten(),
      });
    }

    const { isVerified, verificationNotes = "" } = validation.data;

    const profile = await ChemistProfile.findById(chemistId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy profile not found.",
      });
    }

    profile.isVerified = isVerified;
    profile.verificationNotes = verificationNotes;

    if (isVerified) {
      profile.verifiedAt = new Date();
      profile.verifiedBy = req.user._id;
    } else {
      profile.verifiedAt = null;
      profile.verifiedBy = null;
    }

    await profile.save();

    return res.status(200).json({
      success: true,
      message: isVerified
        ? "Pharmacy verified successfully."
        : "Pharmacy verification rejected or revoked successfully.",
      profile,
    });
  } catch (error) {
    console.error("Update chemist verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update pharmacy verification.",
    });
  }
};

export const getPublicChemists = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      isVerified: true,
      isAcceptingOrders: true,
    };

    if (req.query.city) {
      filter["address.city"] = {
        $regex: req.query.city.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    if (req.query.service) {
      filter.services = {
        $regex: req.query.service.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    const [profiles, total] = await Promise.all([
      ChemistProfile.find(filter)
        .select(
          "pharmacyName contactPerson phone email address services operatingHours profilePhoto isVerified",
        )
        .sort({ pharmacyName: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      ChemistProfile.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      profiles,
    });
  } catch (error) {
    console.error("Get public chemists error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacies.",
    });
  }
};
