import mongoose from "mongoose";
import PatientInsurancePolicy from "../models/patientInsurancePolicy.model.js";
import InsuranceProvider from "../models/insuranceProvider.model.js";
import InsurancePlan from "../models/insurancePlan.model.js";
import {
  patientInsurancePolicySchema,
  reviewPatientInsurancePolicySchema,
  updatePatientInsurancePolicySchema,
} from "../schemas.js";
import uploadInsuranceDocumentToCloudinary from "../utils/uploadInsuranceDocumentToCloudinary.js";
import Notification from "../models/notification.model.js";

const sendInsurancePolicyNotification = async ({
  req,
  recipient,
  sender = null,
  title,
  message,
  policyId,
}) => {
  try {
    const notification = await Notification.create({
      recipient,
      sender,
      type: "insurance-policy-update",
      title,
      message,
      relatedInsurancePolicy: policyId,
    });

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${recipient}`).emit(
        "notification:insurance-policy-update",
        notification,
      );
    }
  } catch (error) {
    console.error("Insurance policy notification error:", error);
  }
};

export const createPatientInsurancePolicy = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can register insurance policies.",
      });
    }

    const validation = patientInsurancePolicySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.errors,
      });
    }

    const data = validation.data;

    const provider = await InsuranceProvider.findOne({
      _id: data.provider,
      isActive: true,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Active insurance provider not found.",
      });
    }

    const plan = await InsurancePlan.findOne({
      _id: data.plan,
      provider: data.provider,
      isActive: true,
    });

    if (!plan) {
      return res.status(404).json({
        success: false,
        message: "Active insurance plan not found for this provider.",
      });
    }

    const existingPolicy = await PatientInsurancePolicy.findOne({
      patient: req.user._id,
      policyNumber: data.policyNumber,
    });

    if (existingPolicy) {
      return res.status(409).json({
        success: false,
        message: "You have already registered this policy number.",
      });
    }

    const policy = await PatientInsurancePolicy.create({
      ...data,
      patient: req.user._id,
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      message: "Insurance policy registered successfully.",
      policy,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This policy number is already registered.",
      });
    }

    console.error("Create patient insurance policy error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to register insurance policy.",
    });
  }
};

export const getMyInsurancePolicies = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their insurance policies.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20),
    );

    const filter = { patient: req.user._id };

    if (req.query.status) {
      if (
        !["pending", "active", "rejected", "expired", "cancelled"].includes(
          req.query.status,
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid policy status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const [policies, total] = await Promise.all([
      PatientInsurancePolicy.find(filter)
        .populate("provider", "name logo website contactEmail contactPhone")
        .populate(
          "plan",
          "name planType premiumAmount premiumFrequency currency coverageLimit",
        )
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      PatientInsurancePolicy.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: policies.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      policies,
    });
  } catch (error) {
    console.error("Get patient insurance policies error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance policies.",
    });
  }
};

export const getPatientInsurancePolicyById = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their insurance policies.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: req.params.policyId,
      patient: req.user._id,
    })
      .populate("provider", "name logo website contactEmail contactPhone")
      .populate(
        "plan",
        "name planType premiumAmount premiumFrequency currency coverageLimit benefits exclusions",
      );

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    return res.status(200).json({
      success: true,
      policy,
    });
  } catch (error) {
    console.error("Get patient insurance policy error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance policy.",
    });
  }
};

export const updatePatientInsurancePolicy = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can update their insurance policies.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const validation = updatePatientInsurancePolicySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.errors,
      });
    }

    const updates = validation.data;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: req.params.policyId,
      patient: req.user._id,
    });

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    if (policy.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Only pending insurance policies can be updated.",
      });
    }

    const startDate = updates.startDate ?? policy.startDate;
    const endDate = updates.endDate ?? policy.endDate;

    if (endDate <= startDate) {
      return res.status(400).json({
        success: false,
        message: "Policy end date must be after the start date.",
      });
    }

    if (updates.policyNumber) {
      const duplicatePolicy = await PatientInsurancePolicy.findOne({
        patient: req.user._id,
        policyNumber: updates.policyNumber,
        _id: { $ne: policy._id },
      });

      if (duplicatePolicy) {
        return res.status(409).json({
          success: false,
          message: "You have already registered this policy number.",
        });
      }
    }

    Object.assign(policy, updates);

    await policy.save();

    return res.status(200).json({
      success: true,
      message: "Insurance policy updated successfully.",
      policy,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This policy number is already registered.",
      });
    }

    console.error("Update patient insurance policy error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update insurance policy.",
    });
  }
};

export const cancelPatientInsurancePolicy = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel their insurance policies.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: req.params.policyId,
      patient: req.user._id,
    });

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    if (!["pending", "active"].includes(policy.status)) {
      return res.status(400).json({
        success: false,
        message: "This insurance policy cannot be cancelled.",
      });
    }

    policy.status = "cancelled";
    await policy.save();

    await sendInsurancePolicyNotification({
      req,
      recipient: policy.patient,
      sender: req.user._id,
      title: "Insurance policy cancelled",
      message: `Your insurance policy ${policy.policyNumber} has been cancelled successfully.`,
      policyId: policy._id,
    });

    return res.status(200).json({
      success: true,
      message: "Insurance policy cancelled successfully.",
      policy,
    });
  } catch (error) {
    console.error("Cancel patient insurance policy error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel insurance policy.",
    });
  }
};

export const reviewPatientInsurancePolicy = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can review insurance policies.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const validation = reviewPatientInsurancePolicySchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.errors,
      });
    }

    const policy = await PatientInsurancePolicy.findById(req.params.policyId);

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    if (policy.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Only pending insurance policies can be reviewed.",
      });
    }

    const { decision, reviewNotes } = validation.data;

    policy.status = decision === "approve" ? "active" : "rejected";
    policy.reviewedBy = req.user._id;
    policy.reviewedAt = new Date();
    policy.reviewNotes = reviewNotes;

    await policy.save();

    await sendInsurancePolicyNotification({
      req,
      recipient: policy.patient,
      sender: req.user._id,
      title:
        decision === "approve"
          ? "Insurance policy approved"
          : "Insurance policy rejected",
      message:
        decision === "approve"
          ? `Your insurance policy ${policy.policyNumber} has been approved.`
          : `Your insurance policy ${policy.policyNumber} has been rejected. Please review the administrator's notes.`,
      policyId: policy._id,
    });

    return res.status(200).json({
      success: true,
      message:
        decision === "approve"
          ? "Insurance policy approved successfully."
          : "Insurance policy rejected successfully.",
      policy,
    });
  } catch (error) {
    console.error("Review patient insurance policy error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review insurance policy.",
    });
  }
};

export const getPendingInsurancePolicies = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending insurance policies.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20),
    );

    const filter = { status: "pending" };

    const [policies, total] = await Promise.all([
      PatientInsurancePolicy.find(filter)
        .populate("patient", "name email")
        .populate("provider", "name logo contactEmail contactPhone")
        .populate("plan", "name planType coverageLimit currency")
        .sort({ createdAt: 1 })
        .skip((page - 1) * limit)
        .limit(limit),
      PatientInsurancePolicy.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: policies.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      policies,
    });
  } catch (error) {
    console.error("Get pending insurance policies error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending insurance policies.",
    });
  }
};

export const uploadPatientInsuranceDocument = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can upload insurance documents.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please provide an insurance document.",
      });
    }

    const { documentType } = req.body;

    if (!["policy-card", "certificate"].includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: "Document type must be policy-card or certificate.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: req.params.policyId,
      patient: req.user._id,
    });

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    if (!["pending", "active"].includes(policy.status)) {
      return res.status(400).json({
        success: false,
        message:
          "Documents can only be uploaded for pending or active policies.",
      });
    }

    const uploadResult = await uploadInsuranceDocumentToCloudinary(
      req.file.buffer,
      `dopest-doc/insurance-policies/${policy._id}`,
    );

    policy.documents.push({
      documentType,
      url: uploadResult.secure_url,
      publicId: uploadResult.public_id,
      format: uploadResult.format || "",
      uploadedAt: new Date(),
    });

    await policy.save();

    return res.status(201).json({
      success: true,
      message: "Insurance document uploaded successfully.",
      documents: policy.documents,
    });
  } catch (error) {
    console.error("Upload insurance document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to upload insurance document.",
    });
  }
};
