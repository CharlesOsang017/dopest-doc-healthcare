import {
  createMedicalEquipment,
  getMyMedicalEquipment,
  getMedicalEquipmentCatalog,
  getMedicalEquipmentById,
  updateMedicalEquipment,
  deleteMedicalEquipment,
  getPendingMedicalEquipment,
  reviewMedicalEquipment,
} from "../services/medicalEquipment.service.js";

const handleError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message: error.message || "An unexpected error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

// CREATE EQUIPMENT LISTING
export const createMedicalEquipmentController = async (req, res) => {
  try {
    const equipment = await createMedicalEquipment({
      user: req.user,
      equipmentData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Medical equipment listed successfully. Awaiting approval.",
      equipment,
    });
  } catch (error) {
    return handleError(error, res, "Create medical equipment");
  }
};

// GET SUPPLIER EQUIPMENT
export const getMyMedicalEquipmentController = async (req, res) => {
  try {
    const equipment = await getMyMedicalEquipment({
      user: req.user,
      filters: {
        isApproved:
          req.query.isApproved === undefined
            ? undefined
            : req.query.isApproved === "true",
        isAvailable:
          req.query.isAvailable === undefined
            ? undefined
            : req.query.isAvailable === "true",
      },
    });

    return res.status(200).json({
      success: true,
      count: equipment.length,
      equipment,
    });
  } catch (error) {
    return handleError(error, res, "Get supplier equipment");
  }
};

// PUBLIC EQUIPMENT CATALOG
export const getMedicalEquipmentCatalogController = async (req, res) => {
  try {
    const result = await getMedicalEquipmentCatalog(req.query);

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get medical equipment catalog");
  }
};

// GET EQUIPMENT DETAILS
export const getMedicalEquipmentByIdController = async (req, res) => {
  try {
    const equipment = await getMedicalEquipmentById({
      equipmentId: req.params.equipmentId,
    });

    return res.status(200).json({
      success: true,
      equipment,
    });
  } catch (error) {
    return handleError(error, res, "Get medical equipment details");
  }
};

// UPDATE EQUIPMENT
export const updateMedicalEquipmentController = async (req, res) => {
  try {
    const equipment = await updateMedicalEquipment({
      user: req.user,
      equipmentId: req.params.equipmentId,
      updateData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Equipment updated successfully. Approval is required again.",
      equipment,
    });
  } catch (error) {
    return handleError(error, res, "Update medical equipment");
  }
};

// DELETE EQUIPMENT
export const deleteMedicalEquipmentController = async (req, res) => {
  try {
    await deleteMedicalEquipment({
      user: req.user,
      equipmentId: req.params.equipmentId,
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment listing deleted successfully.",
    });
  } catch (error) {
    return handleError(error, res, "Delete medical equipment");
  }
};

// ADMIN: PENDING EQUIPMENT
export const getPendingMedicalEquipmentController = async (req, res) => {
  try {
    const result = await getPendingMedicalEquipment({
      user: req.user,
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get pending medical equipment");
  }
};

// ADMIN: APPROVE OR REJECT EQUIPMENT
export const reviewMedicalEquipmentController = async (req, res) => {
  try {
    const result = await reviewMedicalEquipment({
      user: req.user,
      equipmentId: req.params.equipmentId,
      reviewData: req.body,
    });

    return res.status(200).json({
      success: true,
      message:
        result.decision === "approve"
          ? "Medical equipment approved successfully."
          : "Medical equipment rejected successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Review medical equipment");
  }
};
