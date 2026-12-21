import SupplierProfile from "../models/supplierProfile.model.js";
import { createSupplierProfileSchema, validationSchema } from "../schemas.js";

const updateSupplierProfileSchema = createSupplierProfileSchema.partial();

const calculateProfileCompletion = (profile) => {
  const requiredFields = [
    profile.businessName,
    profile.registrationNumber,
    profile.contactPerson,
    profile.phone,
    profile.email,
  ];

  return requiredFields.every(
    (field) => typeof field === "string" && field.trim().length > 0,
  );
};

export const createSupplierProfile = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only suppliers can create supplier profiles.",
      });
    }

    const validation = createSupplierProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier profile information.",
        errors: validation.error.flatten(),
      });
    }

    const existingProfile = await SupplierProfile.findOne({
      user: req.user._id,
    });

    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: "A supplier profile already exists for this account.",
      });
    }

    const profileData = validation.data;

    const profile = await SupplierProfile.create({
      user: req.user._id,
      ...profileData,
      registrationNumber: profileData.registrationNumber.toUpperCase(),
      licenseNumber: profileData.licenseNumber?.toUpperCase() || "",
      profileCompleted: calculateProfileCompletion(profileData),
    });

    return res.status(201).json({
      success: true,
      message: "Supplier profile created successfully.",
      profile,
    });
  } catch (error) {
    console.error("Create supplier profile error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This supplier registration number is already registered.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create supplier profile.",
    });
  }
};

export const getMySupplierProfile = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only suppliers can view their supplier profiles.",
      });
    }

    const profile = await SupplierProfile.findOne({
      user: req.user._id,
    }).populate("user", "name email phone");

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Supplier profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      profile,
    });
  } catch (error) {
    console.error("Get supplier profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve supplier profile.",
    });
  }
};

export const updateSupplierProfile = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only suppliers can update supplier profiles.",
      });
    }

    const validation = updateSupplierProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier profile information.",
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

    const profile = await SupplierProfile.findOne({
      user: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Supplier profile not found.",
      });
    }

    if (updates.address) {
      updates.address = {
        ...profile.address.toObject(),
        ...updates.address,
      };
    }

    if (
      updates.registrationNumber &&
      updates.registrationNumber.toUpperCase() !== profile.registrationNumber
    ) {
      updates.registrationNumber = updates.registrationNumber.toUpperCase();
      profile.verificationStatus = "pending";
      profile.verifiedAt = null;
      profile.verifiedBy = null;
      profile.verificationNotes = "";
    }

    if (updates.licenseNumber !== undefined) {
      updates.licenseNumber = updates.licenseNumber.toUpperCase();
    }

    Object.assign(profile, updates);

    profile.profileCompleted = calculateProfileCompletion(profile);

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Supplier profile updated successfully.",
      profile,
    });
  } catch (error) {
    console.error("Update supplier profile error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This supplier registration number is already registered.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update supplier profile.",
    });
  }
};

export const getPendingSuppliers = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending suppliers.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = { verificationStatus: "pending" };

    const [profiles, total] = await Promise.all([
      SupplierProfile.find(filter)
        .populate("user", "name email phone isActive")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      SupplierProfile.countDocuments(filter),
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
    console.error("Get pending suppliers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending suppliers.",
    });
  }
};

export const updateSupplierVerification = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can update supplier verification.",
      });
    }

    const { supplierId } = req.params;

    if (!supplierId || !supplierId.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier ID.",
      });
    }

    const validation = validationSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier verification information.",
        errors: validation.error.flatten(),
      });
    }

    const { isVerified, verificationNotes = "" } = validation.data;

    const profile = await SupplierProfile.findById(supplierId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Supplier profile not found.",
      });
    }

    profile.verificationStatus = isVerified ? "verified" : "rejected";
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
        ? "Supplier verified successfully."
        : "Supplier verification rejected successfully.",
      profile,
    });
  } catch (error) {
    console.error("Update supplier verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update supplier verification.",
    });
  }
};
