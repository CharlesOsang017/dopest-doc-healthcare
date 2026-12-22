import mongoose from "mongoose";

import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";
import MedicalEquipmentOrderAudit from "../models/medicalEquipmentOrderAudit.model.js";
import SupplierProfile from "../models/supplierProfile.model.js";

import { getHospitalProcurementAccess } from "./hospitalProcurementAccess.service.js";

const createOrderError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const getPagination = (query = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 20),
  );

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

const populateOrder = (query) =>
  query.populate([
    {
      path: "hospital",
      select: "hospitalName registrationNumber phone email address",
    },
    {
      path: "department",
      select: "departmentName departmentCode",
    },
    {
      path: "supplier",
      select: "businessName registrationNumber phone email address",
    },
    {
      path: "budget",
      select:
        "budgetName allocatedAmount reservedAmount spentAmount currency approvalThreshold",
    },
    {
      path: "items.equipment",
      select:
        "equipmentName brand modelNumber category image price currency stockQuantity",
    },
    {
      path: "createdBy",
      select: "name email role",
    },
    {
      path: "approvedBy",
      select: "name email role",
    },
  ]);

const getHospitalOrderFilter = async (user) => {
  const access = await getHospitalProcurementAccess({
    user,
    permission: "canViewOrders",
  });

  const filter = {
    hospital: access.hospitalId,
  };

  if (!access.isHospitalOwner) {
    filter.department = {
      $in: access.departmentIds || [],
    };
  }

  return filter;
};

const getSupplierOrderFilter = async (user) => {
  const supplier = await SupplierProfile.findOne({
    user: user._id,
    verificationStatus: "verified",
  }).select("_id");

  if (!supplier) {
    throw createOrderError(
      403,
      "A verified supplier profile is required to access equipment orders.",
    );
  }

  return {
    supplier: supplier._id,
  };
};

const getAuthorizedOrderFilter = async (user) => {
  if (!user?._id) {
    throw createOrderError(401, "Authentication is required.");
  }

  if (user.role === "hospital" || user.role === "staff") {
    return getHospitalOrderFilter(user);
  }

  if (user.role === "supplier") {
    return getSupplierOrderFilter(user);
  }

  throw createOrderError(
    403,
    "You are not authorized to access medical equipment orders.",
  );
};

export const getMyMedicalEquipmentOrders = async ({ user, query = {} }) => {
  const filter = await getHospitalOrderFilter(user);
  const { page, limit, skip } = getPagination(query);

  if (query.status) {
    filter.status = query.status;
  }

  if (query.approvalStatus) {
    filter.approvalStatus = query.approvalStatus;
  }

  if (query.departmentId) {
    if (!mongoose.Types.ObjectId.isValid(query.departmentId)) {
      throw createOrderError(400, "Invalid department ID.");
    }

    if (!filter.department) {
      filter.department = query.departmentId;
    } else {
      filter.department = {
        $in: filter.department.$in.filter(
          (id) => id.toString() === query.departmentId,
        ),
      };
    }
  }

  const [orders, total] = await Promise.all([
    populateOrder(
      MedicalEquipmentOrder.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
    ),
    MedicalEquipmentOrder.countDocuments(filter),
  ]);

  return {
    orders,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getIncomingMedicalEquipmentOrders = async ({
  user,
  query = {},
}) => {
  const filter = await getSupplierOrderFilter(user);
  const { page, limit, skip } = getPagination(query);

  if (query.status) {
    filter.status = query.status;
  }

  const [orders, total] = await Promise.all([
    populateOrder(
      MedicalEquipmentOrder.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
    ),
    MedicalEquipmentOrder.countDocuments(filter),
  ]);

  return {
    orders,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getMedicalEquipmentOrderDetails = async ({ user, orderId }) => {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw createOrderError(400, "Invalid medical equipment order ID.");
  }

  const accessFilter = await getAuthorizedOrderFilter(user);

  const order = await populateOrder(
    MedicalEquipmentOrder.findOne({
      _id: orderId,
      ...accessFilter,
    }),
  );

  if (!order) {
    throw createOrderError(
      404,
      "Medical equipment order not found or you do not have access to it.",
    );
  }

  return order;
};

export const getMedicalEquipmentOrderAuditHistory = async ({
  user,
  orderId,
  query = {},
}) => {
  const order = await getMedicalEquipmentOrderDetails({
    user,
    orderId,
  });

  const { page, limit, skip } = getPagination(query);

  const filter = {
    order: order._id,
  };

  const [history, total] = await Promise.all([
    MedicalEquipmentOrderAudit.find(filter)
      .populate("performedBy", "name email role")
      .populate("budget", "budgetName currency")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    MedicalEquipmentOrderAudit.countDocuments(filter),
  ]);

  return {
    orderNumber: order.orderNumber,
    history,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};
