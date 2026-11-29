import mongoose from "mongoose";
import { createTestSchema } from "../schemas.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import { z } from "zod";

const updateTestSchema = createTestSchema.partial();

const getLaboratoryProfile = async (userId) => {
  return LaboratoryProfile.findOne({ user: userId });
};

// Create a laboratory test
export const createLaboratoryTest = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can manage their test catalogue.",
      });
    }

    const validation = createTestSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory test information.",
        errors: validation.error.flatten(),
      });
    }

    const laboratory = await getLaboratoryProfile(req.user._id);

    if (!laboratory || !laboratory.isVerified) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const test = await LaboratoryTest.create({
      ...validation.data,
      laboratory: laboratory._id,
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory test created successfully.",
      test,
    });
  } catch (error) {
    console.error("Create laboratory test error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This test already exists in your catalogue.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory test.",
    });
  }
};

// Get own laboratory test catalogue
export const getMyLaboratoryTests = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can access their test catalogue.",
      });
    }

    const laboratory = await getLaboratoryProfile(req.user._id);

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory profile not found.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = { laboratory: laboratory._id };

    if (req.query.category) {
      filter.category = {
        $regex: req.query.category.trim(),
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

    const [tests, total] = await Promise.all([
      LaboratoryTest.find(filter)
        .sort({ testName: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      LaboratoryTest.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      tests,
    });
  } catch (error) {
    console.error("Get laboratory tests error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory tests.",
    });
  }
};

// Update an existing laboratory test
export const updateLaboratoryTest = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can update their tests.",
      });
    }

    const { testId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory test ID.",
      });
    }

    const validation = updateTestSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory test information.",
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

    const laboratory = await getLaboratoryProfile(req.user._id);

    if (!laboratory || !laboratory.isVerified) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const test = await LaboratoryTest.findOneAndUpdate(
      {
        _id: testId,
        laboratory: laboratory._id,
      },
      {
        $set: updates,
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Laboratory test not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Laboratory test updated successfully.",
      test,
    });
  } catch (error) {
    console.error("Update laboratory test error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This test already exists in your catalogue.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update laboratory test.",
    });
  }
};

export const updateLaboratoryTestAvailability = async (req, res) => {
  try {
    if (req.user.role !== "laboratory") {
      return res.status(403).json({
        success: false,
        message: "Only laboratories can manage test availability.",
      });
    }

    const { testId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory test ID.",
      });
    }

    const schema = z.object({
      isAvailable: z.boolean(),
    });

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability information.",
        errors: validation.error.flatten(),
      });
    }

    const laboratory = await getLaboratoryProfile(req.user._id);

    if (!laboratory || !laboratory.isVerified) {
      return res.status(403).json({
        success: false,
        message: "A verified laboratory profile is required.",
      });
    }

    const test = await LaboratoryTest.findOneAndUpdate(
      {
        _id: testId,
        laboratory: laboratory._id,
      },
      {
        $set: {
          isAvailable: validation.data.isAvailable,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Laboratory test not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: validation.data.isAvailable
        ? "Laboratory test is now available."
        : "Laboratory test is no longer available.",
      test,
    });
  } catch (error) {
    console.error("Update laboratory test availability error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update test availability.",
    });
  }
};

export const getPublicLaboratoryTests = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      isAvailable: true,
    };

    if (req.query.search) {
      const search = req.query.search.trim();

      filter.testName = {
        $regex: search,
        $options: "i",
      };
    }

    if (req.query.category) {
      filter.category = {
        $regex: req.query.category.trim(),
        $options: "i",
      };
    }

    if (req.query.laboratoryId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.laboratoryId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid laboratory ID.",
        });
      }

      filter.laboratory = req.query.laboratoryId;
    }

    const verifiedLaboratories = await LaboratoryProfile.find({
      isVerified: true,
      isAcceptingOrders: true,
    }).distinct("_id");

    filter.laboratory = filter.laboratory
      ? {
          $in: verifiedLaboratories.filter(
            (id) => id.toString() === filter.laboratory.toString(),
          ),
        }
      : { $in: verifiedLaboratories };

    const [tests, total] = await Promise.all([
      LaboratoryTest.find(filter)
        .populate("laboratory", "laboratoryName address phone operatingHours")
        .sort({ testName: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      LaboratoryTest.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      tests,
    });
  } catch (error) {
    console.error("Get public laboratory tests error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve laboratory tests.",
    });
  }
};
