import MedicalEquipment from "../models/medicalEquipment.model.js";
import MedicalEquipmentOrder from "../models/medicalEquipmentOrder.model.js";

const createStockError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const restoreMedicalEquipmentOrderStock = async ({
  order,
  performedBy,
  reason = "",
  session,
}) => {
  if (!order?._id || !Array.isArray(order.items) || order.items.length === 0) {
    throw createStockError(400, "Invalid medical equipment order.");
  }

  if (!session) {
    throw createStockError(
      500,
      "A database transaction is required to restore equipment stock.",
    );
  }

  // Claim the reservation before restoring stock.
  const updatedOrder = await MedicalEquipmentOrder.findOneAndUpdate(
    {
      _id: order._id,
      stockReservationStatus: "reserved",
    },
    {
      $set: {
        stockReservationStatus: "restored",
      },
    },
    {
      returnDocument: "after",
      session,
    },
  );

  if (!updatedOrder) {
    const currentOrder = await MedicalEquipmentOrder.findById(order._id)
      .session(session)
      .select("stockReservationStatus");

    if (currentOrder?.stockReservationStatus === "restored") {
      return {
        success: true,
        alreadyRestored: true,
        message: "Equipment stock was already restored.",
      };
    }

    throw createStockError(
      409,
      "Equipment stock reservation could not be restored.",
    );
  }

  for (const item of order.items) {
    const quantity = Number(item.quantity);

    if (!Number.isInteger(quantity) || quantity < 1) {
      throw createStockError(
        400,
        `Invalid reserved quantity for "${item.equipmentName}".`,
      );
    }

    const equipment = await MedicalEquipment.findOneAndUpdate(
      {
        _id: item.equipment,
        supplier: order.supplier,
      },
      [
        {
          $set: {
            stockQuantity: {
              $add: [{ $ifNull: ["$stockQuantity", 0] }, quantity],
            },
            isAvailable: {
              $gt: [
                {
                  $add: [{ $ifNull: ["$stockQuantity", 0] }, quantity],
                },
                0,
              ],
            },
          },
        },
      ],
      {
        returnDocument: "after",
        updatePipeline: true,
        session,
      },
    );

    if (!equipment) {
      throw createStockError(
        404,
        `Equipment "${item.equipmentName}" could not be found for this supplier.`,
      );
    }
  }

  return {
    success: true,
    alreadyRestored: false,
    performedBy,
    message: reason || "Medical equipment stock restored successfully.",
  };
};
