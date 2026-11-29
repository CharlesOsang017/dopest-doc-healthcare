import mongoose from "mongoose";
import { createLaboratoryOrderSchema } from "../schemas";

export const createLaboratoryOrder = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can create laboratory orders.",
      });
    }

    const validation = createLaboratoryOrderSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid laboratory order information.",
        errors: validation.error.flatten(),
      });
    }

    const { laboratoryId, tests, clinicalNotes } = validation.data;

    const laboratory = await LaboratoryProfile.findOne({
      _id: laboratoryId,
      isVerified: true,
      isAcceptingOrders: true,
    });

    if (!laboratory) {
      return res.status(404).json({
        success: false,
        message: "Laboratory not found or not accepting orders.",
      });
    }

    // Prices will be obtained from the laboratory's approved test catalogue.
    // Catalogue integration will be implemented in the next steps.
    return res.status(501).json({
      success: false,
      message:
        "Laboratory test pricing is not yet configured. Order creation will be enabled after the test catalogue is implemented.",
    });
  } catch (error) {
    console.error("Create laboratory order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory order.",
    });
  }
};
