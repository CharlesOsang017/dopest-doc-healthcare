import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import { createCourierSchema, updateCourierStatusSchema } from "../schemas.js";

export const createCourier = async (req, res) => {
  try {
    const validation = createCourierSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid courier registration information.",
        errors: validation.error.flatten(),
      });
    }

    const { name, email, password, phone } = validation.data;

    const existingUser = await User.findOne({ email }).select("_id");

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email address already exists.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const courier = await User.create({
      name,
      email,
      password: hashedPassword,
      phone,
      role: "courier",
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      message: "Courier account created successfully.",
      courier: {
        _id: courier._id,
        name: courier.name,
        email: courier.email,
        phone: courier.phone,
        role: courier.role,
        isActive: courier.isActive,
        createdAt: courier.createdAt,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email address already exists.",
      });
    }

    console.error("Create courier error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create courier account.",
    });
  }
};

export const getAllCouriers = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const filter = {
      role: "courier",
    };

    if (req.query.isActive !== undefined) {
      if (!["true", "false"].includes(req.query.isActive)) {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false.",
        });
      }

      filter.isActive = req.query.isActive === "true";
    }

    const skip = (page - 1) * limit;

    const [couriers, total] = await Promise.all([
      User.find(filter)
        .select("name email phone role isActive createdAt updatedAt")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      pagination: {
        total,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        pageSize: limit,
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
      couriers,
    });
  } catch (error) {
    console.error("Get couriers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve courier accounts.",
    });
  }
};

export const updateCourierStatus = async (req, res) => {
  try {
    const { courierId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(courierId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid courier ID.",
      });
    }

    const validation = updateCourierStatusSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid courier status information.",
        errors: validation.error.flatten(),
      });
    }

    const courier = await User.findOneAndUpdate(
      {
        _id: courierId,
        role: "courier",
      },
      {
        $set: {
          isActive: validation.data.isActive,
        },
        ...(validation.data.isActive
          ? {}
          : {
              $inc: {
                tokenVersion: 1,
              },
            }),
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("name email phone role isActive tokenVersion");

    if (!courier) {
      return res.status(404).json({
        success: false,
        message: "Courier account not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: validation.data.isActive
        ? "Courier account activated successfully."
        : "Courier account deactivated successfully.",
      courier,
    });
  } catch (error) {
    console.error("Update courier status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update courier account status.",
    });
  }
};
