import { createMedicalEquipmentOrder } from "../services/medicalEquipmentOrder.service.js";

import {
  getMyMedicalEquipmentOrders,
  getIncomingMedicalEquipmentOrders,
  getMedicalEquipmentOrderDetails,
  getMedicalEquipmentOrderAuditHistory,
} from "../services/medicalEquipmentOrderManagement.service.js";

import {
  acceptMedicalEquipmentOrder,
  rejectMedicalEquipmentOrder,
} from "../services/medicalEquipmentOrderSupplier.service.js";

import { updateMedicalEquipmentOrderProgress } from "../services/medicalEquipmentOrderProgress.service.js";

import {
  cancelMedicalEquipmentOrder,
  approveMedicalEquipmentOrder,
  rejectMedicalEquipmentOrderApproval,
} from "../services/medicalEquipmentOrderHospital.service.js";

const handleError = (error, res, operation) => {
  console.error(`${operation} error:`, error);

  return res.status(error.status || 500).json({
    success: false,
    message: error.message || "An unexpected error occurred.",
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

// CREATE HOSPITAL EQUIPMENT ORDER
export const createMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await createMedicalEquipmentOrder({
      user: req.user,
      orderData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Medical equipment order created successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Create medical equipment order");
  }
};

// GET HOSPITAL EQUIPMENT ORDERS
export const getMyMedicalEquipmentOrdersController = async (req, res) => {
  try {
    const result = await getMyMedicalEquipmentOrders({
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get hospital equipment orders");
  }
};

// GET INCOMING SUPPLIER ORDERS
export const getIncomingMedicalEquipmentOrdersController = async (req, res) => {
  try {
    const result = await getIncomingMedicalEquipmentOrders({
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get incoming equipment orders");
  }
};

// GET EQUIPMENT ORDER DETAILS
export const getMedicalEquipmentOrderDetailsController = async (req, res) => {
  try {
    const order = await getMedicalEquipmentOrderDetails({
      user: req.user,
      orderId: req.params.orderId,
    });

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    return handleError(error, res, "Get equipment order details");
  }
};

// GET EQUIPMENT ORDER AUDIT HISTORY
export const getMedicalEquipmentOrderAuditHistoryController = async (
  req,
  res,
) => {
  try {
    const result = await getMedicalEquipmentOrderAuditHistory({
      user: req.user,
      orderId: req.params.orderId,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleError(error, res, "Get equipment order audit history");
  }
};

// SUPPLIER: ACCEPT ORDER
export const acceptMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await acceptMedicalEquipmentOrder({
      user: req.user,
      orderId: req.params.orderId,
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order accepted successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Accept equipment order");
  }
};

// SUPPLIER: REJECT ORDER
export const rejectMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await rejectMedicalEquipmentOrder({
      user: req.user,
      orderId: req.params.orderId,
      rejectionReason: req.body.rejectionReason,
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order rejected successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Reject equipment order");
  }
};

// SUPPLIER: UPDATE ORDER PROGRESS
export const updateMedicalEquipmentOrderProgressController = async (
  req,
  res,
) => {
  try {
    const order = await updateMedicalEquipmentOrderProgress({
      user: req.user,
      orderId: req.params.orderId,
      progressData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order progress updated successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Update equipment order progress");
  }
};

// HOSPITAL: CANCEL ORDER
export const cancelMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await cancelMedicalEquipmentOrder({
      user: req.user,
      orderId: req.params.orderId,
      cancellationData: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order cancelled successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Cancel equipment order");
  }
};

// HOSPITAL: APPROVE ORDER
export const approveMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await approveMedicalEquipmentOrder({
      user: req.user,
      orderId: req.params.orderId,
      approvalData: {
        ...req.body,
        decision: "approve",
      },
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order approved successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Approve equipment order");
  }
};

// HOSPITAL: REJECT ORDER APPROVAL
export const rejectMedicalEquipmentOrderApprovalController = async (
  req,
  res,
) => {
  try {
    const order = await rejectMedicalEquipmentOrderApproval({
      user: req.user,
      orderId: req.params.orderId,
      approvalData: {
        ...req.body,
        decision: "reject",
      },
    });

    return res.status(200).json({
      success: true,
      message: "Medical equipment order approval rejected successfully.",
      order,
    });
  } catch (error) {
    return handleError(error, res, "Reject equipment order approval");
  }
};
