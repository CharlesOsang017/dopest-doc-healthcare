import mongoose from "mongoose";
import { z } from "zod";
import { medicineSchema } from "../schemas.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";

const updateMedicineSchema = medicineSchema.partial();

const getVerifiedChemistProfile = async (userId) => {
  return ChemistProfile.findOne({
    user: userId,
    isVerified: true,
  });
};

export const createPharmacyMedicine = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can register medicines.",
      });
    }

    const validation = medicineSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine information.",
        errors: validation.error.flatten(),
      });
    }

    const pharmacy = await getVerifiedChemistProfile(req.user._id);

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy must be verified before registering medicines.",
      });
    }

    const medicineData = validation.data;

    if (medicineData.expiryDate && medicineData.expiryDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Medicine expiry date must be in the future.",
      });
    }

    const medicine = await PharmacyMedicine.create({
      pharmacy: pharmacy._id,
      ...medicineData,
      isAvailable: medicineData.stockQuantity > 0,
    });

    return res.status(201).json({
      success: true,
      message: "Medicine registered successfully.",
      medicine,
    });
  } catch (error) {
    console.error("Create pharmacy medicine error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This medicine already exists in your pharmacy catalogue.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to register medicine.",
    });
  }
};

export const getMyPharmacyMedicines = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can view their medicine catalogue.",
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
    });

    if (!pharmacy) {
      return res.status(404).json({
        success: false,
        message: "Pharmacy profile not found.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      pharmacy: pharmacy._id,
    };

    if (req.query.category) {
      filter.category = {
        $regex: req.query.category
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    if (req.query.isAvailable !== undefined) {
      if (!["true", "false"].includes(req.query.isAvailable)) {
        return res.status(400).json({
          success: false,
          message: "Invalid availability filter.",
        });
      }

      filter.isAvailable = req.query.isAvailable === "true";
    }

    const [medicines, total] = await Promise.all([
      PharmacyMedicine.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      PharmacyMedicine.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      medicines,
    });
  } catch (error) {
    console.error("Get pharmacy medicines error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy medicines.",
    });
  }
};

export const updatePharmacyMedicine = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can update medicines.",
      });
    }

    const { medicineId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(medicineId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine ID.",
      });
    }

    const validation = updateMedicineSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine information.",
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

    const pharmacy = await getVerifiedChemistProfile(req.user._id);

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy must be verified to update medicines.",
      });
    }

    if (updates.expiryDate && updates.expiryDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Medicine expiry date must be in the future.",
      });
    }

    const medicine = await PharmacyMedicine.findOne({
      _id: medicineId,
      pharmacy: pharmacy._id,
    });

    if (!medicine) {
      return res.status(404).json({
        success: false,
        message: "Medicine not found in your pharmacy catalogue.",
      });
    }

    Object.assign(medicine, updates);

    if (updates.stockQuantity !== undefined) {
      medicine.isAvailable = updates.stockQuantity > 0;
    }

    await medicine.save();

    return res.status(200).json({
      success: true,
      message: "Medicine updated successfully.",
      medicine,
    });
  } catch (error) {
    console.error("Update pharmacy medicine error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This medicine already exists in your pharmacy catalogue.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update medicine.",
    });
  }
};

export const updatePharmacyMedicineAvailability = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can update medicine availability.",
      });
    }

    const { medicineId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(medicineId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine ID.",
      });
    }

    const validation = z
      .object({
        isAvailable: z.boolean(),
      })
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability information.",
        errors: validation.error.flatten(),
      });
    }

    const pharmacy = await getVerifiedChemistProfile(req.user._id);

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy must be verified.",
      });
    }

    const medicine = await PharmacyMedicine.findOne({
      _id: medicineId,
      pharmacy: pharmacy._id,
    });

    if (!medicine) {
      return res.status(404).json({
        success: false,
        message: "Medicine not found.",
      });
    }

    if (validation.data.isAvailable) {
      if (medicine.stockQuantity <= 0) {
        return res.status(400).json({
          success: false,
          message: "Medicine cannot be available when stock is zero.",
        });
      }

      if (medicine.expiryDate && medicine.expiryDate <= new Date()) {
        return res.status(400).json({
          success: false,
          message: "Expired medicine cannot be marked as available.",
        });
      }
    }

    medicine.isAvailable = validation.data.isAvailable;

    await medicine.save();

    return res.status(200).json({
      success: true,
      message: "Medicine availability updated successfully.",
      medicine,
    });
  } catch (error) {
    console.error("Update medicine availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update medicine availability.",
    });
  }
};

export const getPublicPharmacyMedicines = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const pharmacyFilter = {
      isVerified: true,
      isAcceptingOrders: true,
    };

    if (req.query.city) {
      const city = req.query.city.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      pharmacyFilter["address.city"] = {
        $regex: city,
        $options: "i",
      };
    }

    const verifiedPharmacies =
      await ChemistProfile.find(pharmacyFilter).distinct("_id");

    const filter = {
      pharmacy: { $in: verifiedPharmacies },
      isAvailable: true,
      stockQuantity: { $gt: 0 },
      $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }],
    };

    if (req.query.search) {
      const search = req.query.search
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$and = [
        {
          $or: [
            { medicineName: { $regex: search, $options: "i" } },
            { genericName: { $regex: search, $options: "i" } },
            { brandName: { $regex: search, $options: "i" } },
          ],
        },
      ];
    }

    if (req.query.category) {
      const category = req.query.category
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.category = {
        $regex: category,
        $options: "i",
      };
    }

    if (req.query.pharmacyId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.pharmacyId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid pharmacy ID.",
        });
      }

      filter.pharmacy = {
        $in: verifiedPharmacies.filter(
          (id) => id.toString() === req.query.pharmacyId,
        ),
      };
    }

    const [medicines, total] = await Promise.all([
      PharmacyMedicine.find(filter)
        .populate(
          "pharmacy",
          "pharmacyName phone email address services operatingHours profilePhoto",
        )
        .sort({ medicineName: 1, price: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      PharmacyMedicine.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      medicines,
    });
  } catch (error) {
    console.error("Get public pharmacy medicines error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy medicines.",
    });
  }
};
