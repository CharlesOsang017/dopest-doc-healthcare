import LaboratoryOrder from "../models/laboratoryOder.model.js";
import LaboratoryProfile from "../models/laboratoryPofile.model.js";
import LaboratoryTest from "../models/laboratoryTest.model.js";
import { createLaboratoryOrderSchema } from "../schemas.js";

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

    const { laboratoryId, testIds, clinicalNotes } = validation.data;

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

    const selectedTests = await LaboratoryTest.find({
      _id: { $in: testIds },
      laboratory: laboratory._id,
      isAvailable: true,
    }).lean();

    if (selectedTests.length !== testIds.length) {
      return res.status(400).json({
        success: false,
        message:
          "One or more selected tests are unavailable or do not belong to this laboratory.",
      });
    }

    const orderTests = selectedTests.map((test) => ({
      testName: test.testName,
      description: test.description,
      price: test.price,
    }));

    const totalAmount = orderTests.reduce(
      (total, test) => total + test.price,
      0,
    );

    const order = await LaboratoryOrder.create({
      patient: req.user._id,
      laboratory: laboratory._id,
      tests: orderTests,
      totalAmount,
      clinicalNotes: clinicalNotes || "",
    });

    return res.status(201).json({
      success: true,
      message: "Laboratory order created successfully.",
      order,
    });
  } catch (error) {
    console.error("Create laboratory order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create laboratory order.",
    });
  }
};
