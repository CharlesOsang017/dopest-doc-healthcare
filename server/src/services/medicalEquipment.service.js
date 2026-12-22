import mongoose from "mongoose";
import MedicalEquipment from "../models/medicalEquipment.model.js";
import SupplierProfile from "../models/supplierProfile.model.js";
import {
  createMedicalEquipmentSchema,
  updateMedicalEquipmentSchema,
  reviewMedicalEquipmentSchema,
  medicalEquipmentQuerySchema,
} from "../schemas.js";

const createError = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const validate = (schema, data) => {
  const result = schema.safeParse(data);

  if (!result.success) {
    const error = createError("Invalid medical equipment information.", 400);
    error.errors = result.error.flatten();
    throw error;
  }

  return result.data;
};

const getSupplierProfile = async (userId) => {
  const profile = await SupplierProfile.findOne({ user: userId });

  if (!profile) {
    throw createError("Supplier profile not found.", 404);
  }

  if (profile.verificationStatus !== "verified") {
    throw createError(
      "Your supplier account must be verified before managing equipment.",
      403,
    );
  }

  return profile;
};

const ensureObjectId = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createError("Invalid medical equipment ID.", 400);
  }
};

// CREATE EQUIPMENT LISTING
export const createMedicalEquipment = async ({ user, equipmentData }) => {
  if (user.role !== "supplier") {
    throw createError("Only suppliers can list medical equipment.", 403);
  }

  const supplier = await getSupplierProfile(user._id);
  const data = validate(createMedicalEquipmentSchema, equipmentData);

  const equipment = await MedicalEquipment.create({
    ...data,
    supplier: supplier._id,
    isApproved: false,
    isAvailable: data.stockQuantity > 0,
  });

  return MedicalEquipment.findById(equipment._id).populate(
    "supplier",
    "businessName verificationStatus",
  );
};

// GET SUPPLIER'S EQUIPMENT
export const getMyMedicalEquipment = async ({ user, filters = {} }) => {
  if (user.role !== "supplier") {
    throw createError("Only suppliers can view their equipment listings.", 403);
  }

  const supplier = await SupplierProfile.findOne({ user: user._id });

  if (!supplier) {
    throw createError("Supplier profile not found.", 404);
  }

  const filter = { supplier: supplier._id };

  if (filters.isApproved !== undefined) {
    filter.isApproved = filters.isApproved;
  }

  if (filters.isAvailable !== undefined) {
    filter.isAvailable = filters.isAvailable;
  }

  const equipment = await MedicalEquipment.find(filter)
    .sort({ createdAt: -1 })
    .lean();

  return equipment;
};

// GET PUBLIC EQUIPMENT CATALOG
export const getMedicalEquipmentCatalog = async (query = {}) => {
  const filters = validate(medicalEquipmentQuerySchema, query);

  const filter = {
    isApproved: true,
    isAvailable: true,
    stockQuantity: { $gt: 0 },
  };

  if (filters.category) {
    filter.category = new RegExp(
      `^${filters.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i",
    );
  }

  if (filters.brand) {
    filter.brand = new RegExp(
      filters.brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
  }

  if (filters.condition) {
    filter.condition = filters.condition;
  }

  if (filters.search) {
    filter.$text = { $search: filters.search };
  }

  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    filter.price = {};

    if (filters.minPrice !== undefined) {
      filter.price.$gte = filters.minPrice;
    }

    if (filters.maxPrice !== undefined) {
      filter.price.$lte = filters.maxPrice;
    }
  }

  const sortDirection = filters.sortOrder === "asc" ? 1 : -1;

  const sort = {
    [filters.sortBy]: sortDirection,
    _id: -1,
  };

  const skip = (filters.page - 1) * filters.limit;

  const [equipment, total] = await Promise.all([
    MedicalEquipment.find(filter)
      .populate("supplier", "businessName address phone email")
      .sort(sort)
      .skip(skip)
      .limit(filters.limit)
      .lean(),

    MedicalEquipment.countDocuments(filter),
  ]);

  return {
    equipment,
    pagination: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

// GET EQUIPMENT DETAILS
export const getMedicalEquipmentById = async ({ equipmentId }) => {
  ensureObjectId(equipmentId);

  const equipment = await MedicalEquipment.findOne({
    _id: equipmentId,
    isApproved: true,
    isAvailable: true,
  }).populate("supplier", "businessName address phone email website");

  if (!equipment) {
    throw createError("Medical equipment not found.", 404);
  }

  return equipment;
};

// UPDATE SUPPLIER EQUIPMENT
export const updateMedicalEquipment = async ({
  user,
  equipmentId,
  updateData,
}) => {
  if (user.role !== "supplier") {
    throw createError("Only suppliers can update equipment.", 403);
  }

  ensureObjectId(equipmentId);

  const supplier = await getSupplierProfile(user._id);
  const updates = validate(updateMedicalEquipmentSchema, updateData);

  const equipment = await MedicalEquipment.findOne({
    _id: equipmentId,
    supplier: supplier._id,
  });

  if (!equipment) {
    throw createError("Equipment listing not found.", 404);
  }

  Object.assign(equipment, updates);

  if (updates.stockQuantity !== undefined) {
    equipment.isAvailable = updates.stockQuantity > 0;
  }

  // Changes to product details require a fresh administrator review.
  equipment.isApproved = false;
  equipment.approvedBy = null;
  equipment.approvedAt = null;

  await equipment.save();

  return equipment;
};

// DELETE SUPPLIER EQUIPMENT
export const deleteMedicalEquipment = async ({ user, equipmentId }) => {
  if (user.role !== "supplier") {
    throw createError("Only suppliers can delete equipment.", 403);
  }

  ensureObjectId(equipmentId);

  const supplier = await getSupplierProfile(user._id);

  const equipment = await MedicalEquipment.findOneAndDelete({
    _id: equipmentId,
    supplier: supplier._id,
  });

  if (!equipment) {
    throw createError("Equipment listing not found.", 404);
  }

  return equipment;
};

// ADMIN: GET PENDING EQUIPMENT
export const getPendingMedicalEquipment = async ({
  user,
  page = 1,
  limit = 20,
}) => {
  if (user.role !== "admin") {
    throw createError("Only administrators can review equipment.", 403);
  }

  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 20));

  const filter = { isApproved: false };

  const [equipment, total] = await Promise.all([
    MedicalEquipment.find(filter)
      .populate("supplier", "businessName email phone verificationStatus")
      .sort({ createdAt: 1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize)
      .lean(),

    MedicalEquipment.countDocuments(filter),
  ]);

  return {
    equipment,
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

// ADMIN: APPROVE OR REJECT EQUIPMENT
export const reviewMedicalEquipment = async ({
  user,
  equipmentId,
  reviewData,
}) => {
  if (user.role !== "admin") {
    throw createError("Only administrators can review equipment.", 403);
  }

  ensureObjectId(equipmentId);

  const data = validate(reviewMedicalEquipmentSchema, reviewData);

  const equipment = await MedicalEquipment.findById(equipmentId);

  if (!equipment) {
    throw createError("Medical equipment not found.", 404);
  }

  const supplier = await SupplierProfile.findById(equipment.supplier);

  if (!supplier || supplier.verificationStatus !== "verified") {
    throw createError(
      "Equipment cannot be approved because its supplier is not verified.",
      400,
    );
  }

  equipment.isApproved = data.decision === "approve";
  equipment.approvedBy = data.decision === "approve" ? user._id : null;
  equipment.approvedAt = data.decision === "approve" ? new Date() : null;

  await equipment.save();

  return {
    equipment,
    decision: data.decision,
    notes: data.notes,
  };
};
