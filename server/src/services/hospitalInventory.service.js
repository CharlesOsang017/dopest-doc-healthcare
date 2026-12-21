import mongoose from "mongoose";

import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalInventory from "../models/hospitalInventory.model.js";
import HospitalInventoryMovement from "../models/hospitalInventoryMovement.model.js";

import {
  createHospitalInventorySchema,
  updateHospitalInventorySchema,
  createHospitalInventoryMovementSchema,
} from "../schemas.js";

import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

const createInventoryError = (status, message, errors = null) => {
  const error = new Error(message);
  error.status = status;

  if (errors) error.errors = errors;

  return error;
};

const validateInput = (schema, data, message) => {
  const result = schema.safeParse(data);

  if (!result.success) {
    throw createInventoryError(400, message, result.error.flatten());
  }

  return result.data;
};

const verifyDepartment = async ({ hospitalId, departmentId, session }) => {
  if (!departmentId) return null;

  const department = await HospitalDepartment.findOne({
    _id: departmentId,
    hospital: hospitalId,
    isActive: true,
  }).session(session);

  if (!department) {
    throw createInventoryError(404, "Active hospital department not found.");
  }

  return department;
};

const getVerifiedHospital = async (hospitalId, session) => {
  const hospital = await HospitalProfile.findOne({
    _id: hospitalId,
    licenseVerificationStatus: "verified",
  }).session(session);

  if (!hospital) {
    throw createInventoryError(
      403,
      "Your hospital profile must be verified to manage inventory.",
    );
  }

  return hospital;
};

const ensureDepartmentInventoryAccess = (access, departmentId) => {
  if (!access.isHospitalOwner && !departmentId) {
    throw createInventoryError(
      403,
      "Only hospital owners can manage hospital-wide inventory.",
    );
  }
};

// CREATE INVENTORY ITEM
export const createHospitalInventoryItem = async ({ user, itemData }) => {
  const data = validateInput(
    createHospitalInventorySchema,
    itemData,
    "Invalid hospital inventory information.",
  );

  const session = await mongoose.startSession();
  let createdItem;

  try {
    await session.withTransaction(async () => {
      const access = await getHospitalProcurementAccess({
        user,
        departmentId: data.departmentId || null,
        permission: "canManageInventory",
      });

      ensureDepartmentInventoryAccess(access, data.departmentId);

      await getVerifiedHospital(access.hospitalId, session);

      const department = await verifyDepartment({
        hospitalId: access.hospitalId,
        departmentId: data.departmentId,
        session,
      });

      const items = await HospitalInventory.create(
        [
          {
            hospital: access.hospitalId,
            department: department?._id || null,
            itemName: data.itemName,
            genericName: data.genericName,
            brandName: data.brandName,
            category: data.category,
            sku: data.sku,
            unit: data.unit,
            quantityOnHand: data.quantityOnHand,
            lowStockThreshold: data.lowStockThreshold,
            reorderQuantity: data.reorderQuantity,
            notes: data.notes,
            createdBy: user._id,
          },
        ],
        { session },
      );

      createdItem = items[0];
    });

    await createdItem.populate("department", "departmentName departmentCode");

    return createdItem;
  } catch (error) {
    if (error.code === 11000) {
      throw createInventoryError(
        409,
        "An inventory item with this SKU already exists in this department.",
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

// GET HOSPITAL INVENTORY
export const getHospitalInventoryItems = async ({ user, filters = {} }) => {
  const access = await getHospitalProcurementAccess({
    user,
    departmentId: filters.departmentId || null,
    permission: "canViewInventory",
  });

  const query = {
    hospital: access.hospitalId,
  };

  if (!access.isHospitalOwner) {
    query.department = { $in: access.departmentIds };
  } else if (filters.departmentId) {
    query.department = filters.departmentId;
  }

  if (filters.category) {
    query.category = filters.category;
  }

  if (filters.isActive !== undefined) {
    query.isActive = filters.isActive;
  }

  if (filters.lowStock === "true") {
    query.$expr = {
      $lte: ["$quantityOnHand", "$lowStockThreshold"],
    };
  }

  if (filters.search) {
    const searchRegex = {
      $regex: filters.search,
      $options: "i",
    };

    query.$and = [
      {
        $or: [
          { itemName: searchRegex },
          { genericName: searchRegex },
          { brandName: searchRegex },
          { sku: searchRegex },
        ],
      },
    ];
  }

  return HospitalInventory.find(query)
    .populate("department", "departmentName departmentCode")
    .populate("createdBy", "name email")
    .populate("updatedBy", "name email")
    .sort({ itemName: 1 });
};

// GET SINGLE INVENTORY ITEM
export const getHospitalInventoryItemById = async ({ user, inventoryId }) => {
  if (!mongoose.Types.ObjectId.isValid(inventoryId)) {
    throw createInventoryError(400, "Invalid inventory item ID.");
  }

  const inventoryItem = await HospitalInventory.findById(inventoryId);

  if (!inventoryItem) {
    throw createInventoryError(404, "Inventory item not found.");
  }

  const access = await getHospitalProcurementAccess({
    user,
    hospitalId: inventoryItem.hospital,
    departmentId: inventoryItem.department,
    permission: "canViewInventory",
  });

  ensureDepartmentInventoryAccess(access, inventoryItem.department);

  await inventoryItem.populate("department", "departmentName departmentCode");

  await inventoryItem.populate("createdBy", "name email");
  await inventoryItem.populate("updatedBy", "name email");

  return inventoryItem;
};

// UPDATE INVENTORY ITEM DETAILS
export const updateHospitalInventoryItem = async ({
  user,
  inventoryId,
  updateData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(inventoryId)) {
    throw createInventoryError(400, "Invalid inventory item ID.");
  }

  const data = validateInput(
    updateHospitalInventorySchema,
    updateData,
    "Invalid hospital inventory update information.",
  );

  const session = await mongoose.startSession();
  let updatedItem;

  try {
    await session.withTransaction(async () => {
      const existingItem =
        await HospitalInventory.findById(inventoryId).session(session);

      if (!existingItem) {
        throw createInventoryError(404, "Inventory item not found.");
      }

      const access = await getHospitalProcurementAccess({
        user,
        hospitalId: existingItem.hospital,
        departmentId: existingItem.department,
        permission: "canManageInventory",
      });

      ensureDepartmentInventoryAccess(access, existingItem.department);

      await getVerifiedHospital(access.hospitalId, session);

      updatedItem = await HospitalInventory.findOneAndUpdate(
        {
          _id: inventoryId,
          hospital: access.hospitalId,
        },
        {
          $set: {
            ...data,
            updatedBy: user._id,
          },
        },
        {
          session,
          returnDocument: "after",
          runValidators: true,
        },
      );

      if (!updatedItem) {
        throw createInventoryError(404, "Inventory item not found.");
      }
    });

    await updatedItem.populate("department", "departmentName departmentCode");

    return updatedItem;
  } finally {
    await session.endSession();
  }
};

// RECORD INVENTORY MOVEMENT
export const recordHospitalInventoryMovement = async ({
  user,
  inventoryId,
  movementData,
}) => {
  if (!mongoose.Types.ObjectId.isValid(inventoryId)) {
    throw createInventoryError(400, "Invalid inventory item ID.");
  }

  const data = validateInput(
    createHospitalInventoryMovementSchema,
    movementData,
    "Invalid hospital inventory movement information.",
  );

  const session = await mongoose.startSession();
  let movement;

  try {
    await session.withTransaction(async () => {
      const inventoryItem = await HospitalInventory.findOne({
        _id: inventoryId,
        isActive: true,
      }).session(session);

      if (!inventoryItem) {
        throw createInventoryError(
          404,
          "Active hospital inventory item not found.",
        );
      }

      const access = await getHospitalProcurementAccess({
        user,
        hospitalId: inventoryItem.hospital,
        departmentId: inventoryItem.department,
        permission: "canManageInventory",
      });

      ensureDepartmentInventoryAccess(access, inventoryItem.department);

      await getVerifiedHospital(access.hospitalId, session);

      const previousQuantity = inventoryItem.quantityOnHand;
      let newQuantity = previousQuantity;

      switch (data.movementType) {
        case "stock-in":
          newQuantity += data.quantity;
          break;

        case "stock-out":
        case "expired":
        case "damaged":
          newQuantity -= data.quantity;
          break;

        case "adjustment":
          newQuantity = data.quantity;
          break;

        default:
          throw createInventoryError(
            400,
            "Unsupported inventory movement type.",
          );
      }

      newQuantity = Number(newQuantity.toFixed(2));

      if (newQuantity < 0) {
        throw createInventoryError(
          400,
          "Insufficient inventory quantity for this movement.",
        );
      }

      if (newQuantity === previousQuantity) {
        throw createInventoryError(
          400,
          "The movement does not change the inventory quantity.",
        );
      }

      const updatedItem = await HospitalInventory.findOneAndUpdate(
        {
          _id: inventoryId,
          hospital: access.hospitalId,
          quantityOnHand: previousQuantity,
          isActive: true,
        },
        {
          $set: {
            quantityOnHand: newQuantity,
            updatedBy: user._id,
          },
        },
        {
          session,
          returnDocument: "after",
          runValidators: true,
        },
      );

      if (!updatedItem) {
        throw createInventoryError(
          409,
          "Inventory changed during this operation. Please retry.",
        );
      }

      const movements = await HospitalInventoryMovement.create(
        [
          {
            hospital: access.hospitalId,
            department: inventoryItem.department,
            inventoryItem: inventoryItem._id,
            performedBy: user._id,
            movementType: data.movementType,
            quantity: data.quantity,
            previousQuantity,
            newQuantity,
            reason: data.reason,
          },
        ],
        { session },
      );

      movement = movements[0];
    });

    await movement.populate("inventoryItem", "itemName sku unit");
    await movement.populate("performedBy", "name email");
    await movement.populate("department", "departmentName departmentCode");

    return movement;
  } finally {
    await session.endSession();
  }
};

// GET INVENTORY MOVEMENT HISTORY
export const getHospitalInventoryMovements = async ({ user, inventoryId }) => {
  if (!mongoose.Types.ObjectId.isValid(inventoryId)) {
    throw createInventoryError(400, "Invalid inventory item ID.");
  }

  const inventoryItem = await HospitalInventory.findById(inventoryId);

  if (!inventoryItem) {
    throw createInventoryError(404, "Inventory item not found.");
  }

  const access = await getHospitalProcurementAccess({
    user,
    hospitalId: inventoryItem.hospital,
    departmentId: inventoryItem.department,
    permission: "canViewInventory",
  });

  ensureDepartmentInventoryAccess(access, inventoryItem.department);

  return HospitalInventoryMovement.find({
    hospital: access.hospitalId,
    inventoryItem: inventoryItem._id,
  })
    .populate("performedBy", "name email")
    .sort({ createdAt: -1 });
};

// GET AUTOMATED LOW-STOCK PROCUREMENT SUGGESTIONS
export const getHospitalLowStockSuggestions = async ({
  user,
  departmentId = null,
}) => {
  const access = await getHospitalProcurementAccess({
    user,
    departmentId,
    permission: "canViewInventory",
  });

  const query = {
    hospital: access.hospitalId,
    isActive: true,
    $expr: {
      $lte: ["$quantityOnHand", "$lowStockThreshold"],
    },
  };

  if (!access.isHospitalOwner) {
    query.department = { $in: access.departmentIds };
  } else if (departmentId) {
    query.department = departmentId;
  }

  const items = await HospitalInventory.find(query)
    .populate("department", "departmentName departmentCode")
    .sort({ quantityOnHand: 1, itemName: 1 });

  return items.map((item) => ({
    inventoryItem: item,
    currentQuantity: item.quantityOnHand,
    lowStockThreshold: item.lowStockThreshold,
    suggestedReorderQuantity: Math.max(
      0,
      item.reorderQuantity - item.quantityOnHand,
    ),
    unit: item.unit,
    priority: item.quantityOnHand === 0 ? "critical" : "low",
  }));
};
