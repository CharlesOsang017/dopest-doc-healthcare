import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalProcurementOrder from "../models/hospitalProcurementOrder.model.js";

const createAnalyticsError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const getHospitalProcurementAnalytics = async ({
  hospitalUserId,
  startDate,
  endDate,
}) => {
  const hospital = await HospitalProfile.findOne({
    user: hospitalUserId,
  }).select("_id hospitalName");

  if (!hospital) {
    throw createAnalyticsError(404, "Hospital profile not found.");
  }

  const match = {
    hospital: hospital._id,
  };

  if (startDate || endDate) {
    match.createdAt = {};

    if (startDate) {
      match.createdAt.$gte = new Date(startDate);
    }

    if (endDate) {
      const inclusiveEndDate = new Date(endDate);
      inclusiveEndDate.setUTCDate(inclusiveEndDate.getUTCDate() + 1);

      match.createdAt.$lt = inclusiveEndDate;
    }
  }

  const [
    statusSummary,
    spendingSummary,
    monthlySpending,
    pharmacySpending,
    medicineSpending,
    orderSummary,
  ] = await Promise.all([
    HospitalProcurementOrder.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$status",
          orderCount: { $sum: 1 },
          orderValue: { $sum: "$totalAmount" },
        },
      },
      { $sort: { orderCount: -1 } },
    ]),

    HospitalProcurementOrder.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalOrderValue: { $sum: "$totalAmount" },
          completedSpending: {
            $sum: {
              $cond: [{ $eq: ["$status", "delivered"] }, "$totalAmount", 0],
            },
          },
          pendingOrderValue: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$status",
                    [
                      "pending",
                      "accepted",
                      "processing",
                      "ready-for-dispatch",
                      "dispatched",
                    ],
                  ],
                },
                "$totalAmount",
                0,
              ],
            },
          },
          rejectedOrderValue: {
            $sum: {
              $cond: [{ $eq: ["$status", "rejected"] }, "$totalAmount", 0],
            },
          },
          cancelledOrderValue: {
            $sum: {
              $cond: [{ $eq: ["$status", "cancelled"] }, "$totalAmount", 0],
            },
          },
        },
      },
    ]),

    HospitalProcurementOrder.aggregate([
      {
        $match: {
          ...match,
          status: "delivered",
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          totalSpending: { $sum: "$totalAmount" },
          orderCount: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
    ]),

    HospitalProcurementOrder.aggregate([
      {
        $match: {
          ...match,
          status: "delivered",
        },
      },
      {
        $group: {
          _id: "$pharmacy",
          totalSpending: { $sum: "$totalAmount" },
          orderCount: { $sum: 1 },
        },
      },
      {
        $lookup: {
          from: "chemistprofiles",
          localField: "_id",
          foreignField: "_id",
          as: "pharmacy",
        },
      },
      { $unwind: "$pharmacy" },
      {
        $project: {
          pharmacyId: "$_id",
          pharmacyName: "$pharmacy.pharmacyName",
          totalSpending: 1,
          orderCount: 1,
        },
      },
      { $sort: { totalSpending: -1 } },
    ]),

    HospitalProcurementOrder.aggregate([
      {
        $match: {
          ...match,
          status: "delivered",
        },
      },
      { $unwind: "$items" },
      {
        $group: {
          _id: {
            medicine: "$items.medicine",
            medicineName: "$items.medicineName",
            strength: "$items.strength",
            dosageForm: "$items.dosageForm",
          },
          totalQuantity: { $sum: "$items.quantity" },
          totalSpending: { $sum: "$items.subtotal" },
          orderCount: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          medicineId: "$_id.medicine",
          medicineName: "$_id.medicineName",
          strength: "$_id.strength",
          dosageForm: "$_id.dosageForm",
          totalQuantity: 1,
          totalSpending: 1,
          orderCount: 1,
        },
      },
      { $sort: { totalSpending: -1 } },
    ]),

    HospitalProcurementOrder.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          averageOrderValue: { $avg: "$totalAmount" },
          deliveredOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
            },
          },
          rejectedOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "rejected"] }, 1, 0],
            },
          },
          cancelledOrders: {
            $sum: {
              $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0],
            },
          },
        },
      },
    ]),
  ]);

  const summary = spendingSummary[0] || {
    totalOrders: 0,
    totalOrderValue: 0,
    completedSpending: 0,
    pendingOrderValue: 0,
    rejectedOrderValue: 0,
    cancelledOrderValue: 0,
  };

  const orderMetrics = orderSummary[0] || {
    averageOrderValue: 0,
    deliveredOrders: 0,
    rejectedOrders: 0,
    cancelledOrders: 0,
  };

  return {
    hospital: {
      id: hospital._id,
      hospitalName: hospital.hospitalName,
    },
    currency: "KES",
    filters: {
      startDate: startDate || null,
      endDate: endDate || null,
    },
    overview: {
      ...summary,
      averageOrderValue: Number(
        (orderMetrics.averageOrderValue || 0).toFixed(2),
      ),
      deliveredOrders: orderMetrics.deliveredOrders,
      rejectedOrders: orderMetrics.rejectedOrders,
      cancelledOrders: orderMetrics.cancelledOrders,
    },
    statusSummary,
    monthlySpending,
    pharmacySpending,
    medicineSpending,
  };
};
