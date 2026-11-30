import mongoose from "mongoose";
import { inventoryAdjustmentSchema } from "../schemas.js";
import ChemistProfile from "../models/chemistProfile.model.js";
import PharmacyMedicine from "../models/pharmacyMedicine.model.js";
import PharmacyInventoryMovement from "../models/pharmacyInventory.model.js";

const getVerifiedChemistProfile = async (userId) => {
  return await ChemistProfile.findOne({
    user: userId,
    isVerified: true,
  });
};

export const adjustPharmacyInventory = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can manage inventory.",
      });
    }

    const { medicineId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(medicineId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine ID.",
      });
    }

    const validation = inventoryAdjustmentSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid inventory adjustment information.",
        errors: validation.error.flatten(),
      });
    }

    const pharmacy = await ChemistProfile.findOne({
      user: req.user._id,
      isVerified: true,
    });

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "A verified pharmacy profile is required.",
      });
    }

    const { movementType, quantity, reason, reference = "" } = validation.data;

    let movement = null;
    let updatedMedicine = null;
    let failureStatus = null;
    let failureMessage = null;

    await session.withTransaction(async () => {
      const medicine = await PharmacyMedicine.findOne({
        _id: medicineId,
        pharmacy: pharmacy._id,
      }).session(session);

      if (!medicine) {
        failureStatus = 404;
        failureMessage = "Medicine not found in your pharmacy.";
        return;
      }

      const previousStock = medicine.stockQuantity;
      let newStock = previousStock;

      switch (movementType) {
        case "stock-in":
        case "return":
          newStock += quantity;
          break;

        case "stock-out":
        case "expired":
        case "damaged":
          newStock -= quantity;
          break;

        case "adjustment":
          newStock = quantity;
          break;

        default:
          failureStatus = 400;
          failureMessage = "Unsupported inventory movement type.";
          return;
      }

      if (newStock < 0) {
        failureStatus = 400;
        failureMessage = "Insufficient stock for this adjustment.";
        return;
      }

      const updated = await PharmacyMedicine.findOneAndUpdate(
        {
          _id: medicineId,
          pharmacy: pharmacy._id,
          stockQuantity: previousStock,
        },
        {
          $set: {
            stockQuantity: newStock,
            isAvailable: newStock > 0,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updated) {
        throw new Error(
          "Inventory changed concurrently. Please retry the adjustment.",
        );
      }

      updatedMedicine = updated;

      const [createdMovement] = await PharmacyInventoryMovement.create(
        [
          {
            pharmacy: pharmacy._id,
            medicine: medicine._id,
            performedBy: req.user._id,
            movementType,
            quantity,
            previousStock,
            newStock,
            reason,
            reference,
          },
        ],
        { session },
      );

      movement = createdMovement;
    });

    if (failureStatus) {
      return res.status(failureStatus).json({
        success: false,
        message: failureMessage,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Pharmacy inventory updated successfully.",
      medicine: updatedMedicine,
      movement,
    });
  } catch (error) {
    console.error("Adjust pharmacy inventory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update pharmacy inventory.",
    });
  } finally {
    await session.endSession();
  }
};

export const getPharmacyInventoryHistory = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only pharmacies can view inventory history.",
      });
    }

    const { medicineId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(medicineId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid medicine ID.",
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

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      pharmacy: pharmacy._id,
      medicine: medicine._id,
    };

    const [movements, total] = await Promise.all([
      PharmacyInventoryMovement.find(filter)
        .populate("performedBy", "name role")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      PharmacyInventoryMovement.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      movements,
    });
  } catch (error) {
    console.error("Get pharmacy inventory history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve inventory history.",
    });
  }
};

export const getPharmacyInventoryStatistics = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can view pharmacy inventory statistics.",
      });
    }

    const pharmacy = await getVerifiedChemistProfile(req.user._id);

    if (!pharmacy) {
      return res.status(403).json({
        success: false,
        message: "Your pharmacy profile must be verified.",
      });
    }

    const [statistics] = await PharmacyMedicine.aggregate([
      {
        $match: {
          pharmacy: pharmacy._id,
        },
      },
      {
        $group: {
          _id: null,
          totalMedicines: { $sum: 1 },

          availableMedicines: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$isAvailable", true] },
                    { $gt: ["$stockQuantity", 0] },
                  ],
                },
                1,
                0,
              ],
            },
          },

          outOfStockMedicines: {
            $sum: {
              $cond: [{ $eq: ["$stockQuantity", 0] }, 1, 0],
            },
          },

          totalStockUnits: {
            $sum: "$stockQuantity",
          },

          estimatedInventoryValue: {
            $sum: {
              $multiply: ["$price", "$stockQuantity"],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalMedicines: 1,
          availableMedicines: 1,
          outOfStockMedicines: 1,
          totalStockUnits: 1,
          estimatedInventoryValue: {
            $round: ["$estimatedInventoryValue", 2],
          },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      statistics: statistics || {
        totalMedicines: 0,
        availableMedicines: 0,
        outOfStockMedicines: 0,
        totalStockUnits: 0,
        estimatedInventoryValue: 0,
      },
    });
  } catch (error) {
    console.error("Get pharmacy inventory statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pharmacy inventory statistics.",
    });
  }
};
