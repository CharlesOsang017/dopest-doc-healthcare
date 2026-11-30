import mongoose from "mongoose";
import { createChemistProfileSchema } from "../schemas.js";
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
