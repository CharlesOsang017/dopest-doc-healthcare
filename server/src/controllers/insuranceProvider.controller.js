import mongoose from "mongoose";
import InsuranceProvider from "../models/insuranceProvider.model.js";
import { insuranceProviderSchema } from "../schemas.js";
import User from "../models/user.model.js";

export const createInsuranceProvider = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can register insurance providers.",
      });
    }

    const validation = insuranceProviderSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const existingProvider = await InsuranceProvider.findOne({
      name: {
        $regex: `^${validation.data.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i",
      },
    });

    if (existingProvider) {
      return res.status(409).json({
        success: false,
        message: "An insurance provider with this name already exists.",
      });
    }

    const provider = await InsuranceProvider.create({
      ...validation.data,
      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Insurance provider created successfully.",
      provider,
    });
  } catch (error) {
    console.error("Create insurance provider error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create insurance provider.",
    });
  }
};

export const getInsuranceProviders = async (req, res) => {
  try {
    const { page = 1, limit = 20, search } = req.query;

    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(100, Math.max(1, Number(limit) || 20));

    const filter = { isActive: true };

    if (search?.trim()) {
      filter.name = {
        $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }

    const [providers, total] = await Promise.all([
      InsuranceProvider.find(filter)
        .select("-createdBy")
        .sort({ name: 1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber),

      InsuranceProvider.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      providers,
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error("Get insurance providers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance providers.",
    });
  }
};

export const updateInsuranceProvider = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can update insurance providers.",
      });
    }

    const { providerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance provider ID.",
      });
    }

    const provider = await InsuranceProvider.findById(providerId);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Insurance provider not found.",
      });
    }

    const validation = insuranceProviderSchema.partial().safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    if (validation.data.name) {
      const duplicate = await InsuranceProvider.findOne({
        _id: { $ne: providerId },
        name: {
          $regex: `^${validation.data.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          $options: "i",
        },
      });

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "An insurance provider with this name already exists.",
        });
      }
    }

    Object.assign(provider, validation.data);
    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Insurance provider updated successfully.",
      provider,
    });
  } catch (error) {
    console.error("Update insurance provider error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update insurance provider.",
    });
  }
};

export const assignInsuranceProviderAccount = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can assign provider accounts.",
      });
    }

    const { providerId } = req.params;
    const { accountUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance provider ID.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(accountUserId)) {
      return res.status(400).json({
        success: false,
        message: "A valid supplier account ID is required.",
      });
    }

    const [provider, accountUser] = await Promise.all([
      InsuranceProvider.findById(providerId),
      User.findById(accountUserId),
    ]);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Insurance provider not found.",
      });
    }

    if (
      !accountUser ||
      !accountUser.isActive ||
      accountUser.role !== "supplier"
    ) {
      return res.status(400).json({
        success: false,
        message: "The account must belong to an active supplier.",
      });
    }

    const existingAssignment = await InsuranceProvider.findOne({
      accountUser: accountUserId,
      _id: { $ne: providerId },
    });

    if (existingAssignment) {
      return res.status(409).json({
        success: false,
        message:
          "This supplier account is already assigned to another insurance provider.",
      });
    }

    provider.accountUser = accountUserId;
    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Insurance provider account assigned successfully.",
      provider,
    });
  } catch (error) {
    console.error("Assign insurance provider account error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to assign insurance provider account.",
    });
  }
};
