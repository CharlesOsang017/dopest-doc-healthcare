import {
  createHospitalInventoryItem,
  getHospitalInventoryItems,
  getHospitalInventoryItemById,
  updateHospitalInventoryItem,
  recordHospitalInventoryMovement,
  getHospitalInventoryMovements,
  getHospitalLowStockSuggestions,
} from "../services/hospitalInventory.service.js";

const handleInventoryError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message:
      error.message || "An unexpected hospital inventory error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

export const createHospitalInventoryItemController = async (req, res) => {
  try {
    const inventoryItem = await createHospitalInventoryItem({
      user: req.user,
      itemData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Hospital inventory item created successfully.",
      inventoryItem,
    });
  } catch (error) {
    return handleInventoryError(error, res, "Create hospital inventory item");
  }
};

export const getHospitalInventoryItemsController = async (req, res) => {
  try {
    const inventoryItems = await getHospitalInventoryItems({
      user: req.user,
      filters: {
        departmentId: req.query.departmentId,
        category: req.query.category,
        isActive:
          req.query.isActive === undefined
            ? undefined
            : req.query.isActive === "true",
        lowStock: req.query.lowStock,
        search: req.query.search,
      },
    });

    return res.status(200).json({
      success: true,
      count: inventoryItems.length,
      inventoryItems,
    });
  } catch (error) {
    return handleInventoryError(error, res, "Get hospital inventory items");
  }
};

export const getHospitalInventoryItemByIdController = async (req, res) => {
  try {
    const inventoryItem = await getHospitalInventoryItemById({
      user: req.user,
      inventoryId: req.params.inventoryItemId,
    });

    return res.status(200).json({
      success: true,
      inventoryItem,
    });
  } catch (error) {
    return handleInventoryError(error, res, "Get hospital inventory item");
  }
};

export const updateHospitalInventoryItemController = async (req, res) => {
  try {
    const inventoryItem = await updateHospitalInventoryItem({
      user: req.user,
      inventoryId: req.params.inventoryItemId,
      updateData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Hospital inventory item updated successfully.",
      inventoryItem,
    });
  } catch (error) {
    return handleInventoryError(error, res, "Update hospital inventory item");
  }
};

export const recordHospitalInventoryMovementController = async (req, res) => {
  try {
    const movement = await recordHospitalInventoryMovement({
      user: req.user,
      inventoryId: req.params.inventoryItemId,
      movementData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Hospital inventory movement recorded successfully.",
      movement,
    });
  } catch (error) {
    return handleInventoryError(
      error,
      res,
      "Record hospital inventory movement",
    );
  }
};

export const getHospitalInventoryMovementsController = async (req, res) => {
  try {
    const movements = await getHospitalInventoryMovements({
      user: req.user,
      inventoryId: req.params.inventoryItemId,
    });

    return res.status(200).json({
      success: true,
      count: movements.length,
      movements,
    });
  } catch (error) {
    return handleInventoryError(error, res, "Get hospital inventory movements");
  }
};

export const getHospitalLowStockSuggestionsController = async (req, res) => {
  try {
    const suggestions = await getHospitalLowStockSuggestions({
      user: req.user,
      departmentId: req.query.departmentId,
    });

    return res.status(200).json({
      success: true,
      count: suggestions.length,
      suggestions,
    });
  } catch (error) {
    return handleInventoryError(
      error,
      res,
      "Get hospital low-stock suggestions",
    );
  }
};
