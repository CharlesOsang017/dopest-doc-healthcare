import mongoose from "mongoose";
import InsurancePlan from "../models/insurancePlan.model.js";
import InsuranceProvider from "../models/insuranceProvider.model.js";
import { insurancePlanSchema } from "../schemas.js";

export const createInsurancePlan = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can create insurance plans.",
      });
    }

    const validation = insurancePlanSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const provider = await InsuranceProvider.findOne({
      _id: validation.data.provider,
      isActive: true,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Active insurance provider not found.",
      });
    }

    const existingPlan = await InsurancePlan.findOne({
      provider: validation.data.provider,
      name: {
        $regex: `^${validation.data.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i",
      },
    });

    if (existingPlan) {
      return res.status(409).json({
        success: false,
        message: "This provider already has a plan with that name.",
      });
    }

    const plan = await InsurancePlan.create({
      ...validation.data,
      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Insurance plan created successfully.",
      plan,
    });
  } catch (error) {
    console.error("Create insurance plan error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create insurance plan.",
    });
  }
};

export const getInsurancePlans = async (req, res) => {
  try {
    const { provider, planType, page = 1, limit = 20 } = req.query;

    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(100, Math.max(1, Number(limit) || 20));

    const filter = { isActive: true };

    if (provider) {
      if (!mongoose.Types.ObjectId.isValid(provider)) {
        return res.status(400).json({
          success: false,
          message: "Invalid insurance provider ID.",
        });
      }

      filter.provider = provider;
    }

    if (planType) {
      if (!["individual", "family", "corporate", "senior"].includes(planType)) {
        return res.status(400).json({
          success: false,
          message: "Invalid insurance plan type.",
        });
      }

      filter.planType = planType;
    }

    const [plans, total] = await Promise.all([
      InsurancePlan.find(filter)
        .populate("provider", "name logo website contactPhone")
        .select("-createdBy")
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber),

      InsurancePlan.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      plans,
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error("Get insurance plans error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance plans.",
    });
  }
};

export const updateInsurancePlan = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can update insurance plans.",
      });
    }

    const { planId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(planId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance plan ID.",
      });
    }

    const plan = await InsurancePlan.findById(planId);

    if (!plan) {
      return res.status(404).json({
        success: false,
        message: "Insurance plan not found.",
      });
    }

    const validation = insurancePlanSchema.partial().safeParse(req.body);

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

    if (validation.data.provider) {
      const provider = await InsuranceProvider.findOne({
        _id: validation.data.provider,
        isActive: true,
      });

      if (!provider) {
        return res.status(404).json({
          success: false,
          message: "Active insurance provider not found.",
        });
      }
    }

    const nextProvider = validation.data.provider || plan.provider;
    const nextName = validation.data.name || plan.name;

    const duplicate = await InsurancePlan.findOne({
      _id: { $ne: planId },
      provider: nextProvider,
      name: {
        $regex: `^${nextName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i",
      },
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This provider already has a plan with that name.",
      });
    }

    Object.assign(plan, validation.data);
    await plan.save();

    return res.status(200).json({
      success: true,
      message: "Insurance plan updated successfully.",
      plan,
    });
  } catch (error) {
    console.error("Update insurance plan error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update insurance plan.",
    });
  }
};
