import mongoose from "mongoose";
import EmergencyRequest from "../models/emergencyRequest.model.js";
import PatientProfile from "../models/patientprofile.model.js";
import { emergencyRequestSchema } from "../schemas.js";

export const createEmergencyRequest = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can create emergency requests.",
      });
    }

    const validation = emergencyRequestSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request details.",
        errors: validation.error.issues,
      });
    }

    const patientProfile = await PatientProfile.findOne({
      user: req.user._id,
    }).select("emergencyContact");

    const emergencyContact = patientProfile?.emergencyContact || {};

    const emergencyRequest = await EmergencyRequest.create({
      patient: req.user._id,
      ...validation.data,
      emergencyContact: {
        name: emergencyContact.name || "",
        phone: emergencyContact.phone || "",
        relationship: emergencyContact.relationship || "",
      },
    });

    return res.status(201).json({
      success: true,
      message: "Emergency request created successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Create emergency request error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while creating the emergency request.",
    });
  }
};

export const getMyEmergencyRequests = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their emergency requests.",
      });
    }

    const emergencyRequests = await EmergencyRequest.find({
      patient: req.user._id,
    })
      .sort({ createdAt: -1 })
      .populate("assignedDoctor", "name email phone")
      .lean();

    return res.status(200).json({
      success: true,
      count: emergencyRequests.length,
      emergencyRequests,
    });
  } catch (error) {
    console.error("Get my emergency requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving emergency requests.",
    });
  }
};

export const getEmergencyRequestById = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their emergency request details.",
      });
    }

    const { requestId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }

    const emergencyRequest = await EmergencyRequest.findOne({
      _id: requestId,
      patient: req.user._id,
    })
      .populate("assignedDoctor", "name email phone")
      .lean();

    if (!emergencyRequest) {
      return res.status(404).json({
        success: false,
        message: "Emergency request not found.",
      });
    }

    return res.status(200).json({
      success: true,
      emergencyRequest,
    });
  } catch (error) {
    console.error("Get emergency request details error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving the emergency request.",
    });
  }
};

export const cancelEmergencyRequest = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel emergency requests.",
      });
    }

    const { requestId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }

    const emergencyRequest = await EmergencyRequest.findOneAndUpdate(
      {
        _id: requestId,
        patient: req.user._id,
        status: "pending",
      },
      {
        $set: {
          status: "cancelled",
          cancelledAt: new Date(),
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!emergencyRequest) {
      return res.status(404).json({
        success: false,
        message: "Emergency request not found or can no longer be cancelled.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Emergency request cancelled successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Cancel emergency request error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while cancelling the emergency request.",
    });
  }
};
