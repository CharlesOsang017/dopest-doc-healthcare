import SupplierProfile from "../models/supplierProfile.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";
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

const notifyOrderUser = async ({ userId, event, subject, message }) => {
  if (!userId) return;

  await notifyUser({
    userId,
    event,
    subject: `${subject} - Dopest Doc Healthcare`,
    message,
    smsMessage: message,
  });
};

const notifyOrderSupplier = async ({ order, event, subject, message }) => {
  try {
    const supplierId = order?.supplier?._id || order?.supplier;

    if (!supplierId) return;

    const supplier = await SupplierProfile.findById(supplierId).select("user");

    if (!supplier?.user) return;

    await notifyOrderUser({
      userId: supplier.user,
      event,
      subject,
      message,
    });
  } catch (error) {
    console.error("Medical equipment supplier notification error:", error);
  }
};

// CREATE HOSPITAL EQUIPMENT ORDER
export const createMedicalEquipmentOrderController = async (req, res) => {
  try {
    const order = await createMedicalEquipmentOrder({
      user: req.user,
      orderData: req.body,
    });

    await notifyOrderSupplier({
      order,
      event: "medical-equipment-order-created",
      subject: "New Medical Equipment Order",
      message: `Your company has received a new medical equipment order (${order.orderNumber}) from a hospital. Please log in to Dopest Doc Healthcare to review it.`,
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

    await notifyOrderUser({
      userId: order.createdBy?._id || order.createdBy,
      event: "medical-equipment-order-accepted",
      subject: "Medical Equipment Order Accepted",
      message: `Your medical equipment order (${order.orderNumber}) has been accepted by the supplier.`,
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

    await notifyOrderUser({
      userId: order.createdBy?._id || order.createdBy,
      event: "medical-equipment-order-rejected",
      subject: "Medical Equipment Order Rejected",
      message: `Your medical equipment order (${order.orderNumber}) was rejected by the supplier. Reason: ${order.rejectionReason || req.body.rejectionReason}`,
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

    const progressMessages = {
      processing: "Your medical equipment order is now being processed.",
      "ready-for-dispatch":
        "Your medical equipment order is ready for dispatch.",
      dispatched: `Your medical equipment order has been dispatched. Tracking number: ${order.trackingNumber || "Check your order details"}.`,
      delivered: "Your medical equipment order has been marked as delivered.",
    };

    await notifyOrderUser({
      userId: order.createdBy?._id || order.createdBy,
      event: `medical-equipment-order-${order.status}`,
      subject: "Medical Equipment Order Update",
      message: `${progressMessages[order.status]} Order: ${order.orderNumber}.`,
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

    await notifyOrderSupplier({
      order,
      event: "medical-equipment-order-cancelled",
      subject: "Medical Equipment Order Cancelled",
      message: `The hospital has cancelled medical equipment order (${order.orderNumber}). Reason: ${order.cancellationReason || req.body.cancellationReason}`,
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

    await notifyOrderSupplier({
      order,
      event: "medical-equipment-order-approved",
      subject: "Medical Equipment Order Approved",
      message: `The hospital has approved medical equipment order (${order.orderNumber}). You may now review and accept it.`,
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

    await notifyOrderSupplier({
      order,
      event: "medical-equipment-order-approval-rejected",
      subject: "Medical Equipment Order Approval Rejected",
      message: `The hospital rejected approval for medical equipment order (${order.orderNumber}). Reason: ${order.approvalRejectionReason || req.body.notes}`,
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
