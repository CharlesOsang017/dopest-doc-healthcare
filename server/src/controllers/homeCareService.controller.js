import HomeCareService from "../models/homeCareService.model.js";
import DoctorProfile from "../models/doctorProfile.model.js";
import { homeCareServiceSchema } from "../schemas.js";

export const createHomeCareService = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can create home care services.",
      });
    }

    const doctorProfile = await DoctorProfile.findOne({
      user: req.user._id,
      licenseVerificationStatus: "verified",
    });

    if (!doctorProfile) {
      return res.status(403).json({
        success: false,
        message:
          "Your doctor profile must be verified to offer home care services.",
      });
    }

    const validation = homeCareServiceSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const service = await HomeCareService.create({
      ...validation.data,
      provider: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Home care service created successfully.",
      service,
    });
  } catch (error) {
    console.error("Create home care service error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create home care service.",
    });
  }
};

export const getMyHomeCareServices = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access their home care services.",
      });
    }

    const services = await HomeCareService.find({
      provider: req.user._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error) {
    console.error("Get home care services error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve home care services.",
    });
  }
};

export const getActiveHomeCareServices = async (req, res) => {
  try {
    const filter = { isActive: true };

    if (req.query.category) {
      filter.category = req.query.category;
    }

    const services = await HomeCareService.find(filter)
      .populate("provider", "name email phone")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error) {
    console.error("Get active home care services error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve home care services.",
    });
  }
};
