import mongoose from "mongoose";
import InsurancePolicyRenewal from "../models/insurancePolicyRenewal.model.js";
import PatientInsurancePolicy from "../models/patientInsurancePolicy.model.js";
import {
  createInsurancePolicyRenewalSchema,
  reviewInsurancePolicyRenewalSchema,
} from "../schemas.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

export const createInsurancePolicyRenewal = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can request policy renewals.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const validation = createInsurancePolicyRenewalSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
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

    if (!["active", "expired"].includes(policy.status)) {
      return res.status(400).json({
        success: false,
        message: "Only active or expired policies can be renewed.",
      });
    }

    const { requestedStartDate, requestedEndDate } = validation.data;

    if (requestedStartDate < policy.endDate) {
      return res.status(400).json({
        success: false,
        message:
          "Renewal start date cannot be before the current policy end date.",
      });
    }

    const existingRenewal = await InsurancePolicyRenewal.findOne({
      policy: policy._id,
      status: "pending",
    });

    if (existingRenewal) {
      return res.status(409).json({
        success: false,
        message: "A renewal request is already pending for this policy.",
      });
    }

    const renewal = await InsurancePolicyRenewal.create({
      policy: policy._id,
      patient: req.user._id,
      requestedStartDate,
      requestedEndDate,
    });

    // Notify administrators about the new renewal request.
    const admins = await mongoose
      .model("User")
      .find({
        role: "admin",
        isActive: true,
      })
      .select("_id");

    await Promise.all(
      admins.map((admin) =>
        notifyUser({
          userId: admin._id,
          event: "insurance-policy-renewal-requested",
          subject:
            "New Insurance Policy Renewal Request - Dopest Doc Healthcare",
          message:
            "A patient has submitted an insurance policy renewal request. Please log in to Dopest Doc Healthcare to review it.",
          smsMessage:
            "New insurance policy renewal request received. Please log in to Dopest Doc Healthcare to review it.",
        }),
      ),
    );

    return res.status(201).json({
      success: true,
      message: "Insurance policy renewal requested successfully.",
      renewal,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A renewal request is already pending for this policy.",
      });
    }

    console.error("Create insurance policy renewal error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to request insurance policy renewal.",
    });
  }
};

export const getMyInsurancePolicyRenewals = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their renewal requests.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const renewals = await InsurancePolicyRenewal.find({
      patient: req.user._id,
    })
      .populate("policy", "policyNumber status startDate endDate")
      .populate("reviewedBy", "firstName lastName email")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await InsurancePolicyRenewal.countDocuments({
      patient: req.user._id,
    });

    return res.status(200).json({
      success: true,
      count: renewals.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      renewals,
    });
  } catch (error) {
    console.error("Get patient insurance policy renewals error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve renewal requests.",
    });
  }
};

export const getPendingInsurancePolicyRenewals = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending renewals.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const renewals = await InsurancePolicyRenewal.find({
      status: "pending",
    })
      .populate("patient", "firstName lastName email")
      .populate("policy", "policyNumber status startDate endDate")
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await InsurancePolicyRenewal.countDocuments({
      status: "pending",
    });

    return res.status(200).json({
      success: true,
      count: renewals.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      renewals,
    });
  } catch (error) {
    console.error("Get pending insurance policy renewals error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending renewal requests.",
    });
  }
};

export const reviewInsurancePolicyRenewal = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can review renewal requests.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.renewalId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid renewal request ID.",
      });
    }

    const validation = reviewInsurancePolicyRenewalSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const renewal = await InsurancePolicyRenewal.findById(req.params.renewalId);

    if (!renewal) {
      return res.status(404).json({
        success: false,
        message: "Renewal request not found.",
      });
    }

    if (renewal.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "This renewal request has already been reviewed.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: renewal.policy,
      patient: renewal.patient,
    });

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Associated insurance policy not found.",
      });
    }

    if (validation.data.decision === "approve") {
      if (!["active", "expired"].includes(policy.status)) {
        return res.status(400).json({
          success: false,
          message: "This policy is no longer eligible for renewal.",
        });
      }

      policy.startDate = renewal.requestedStartDate;
      policy.endDate = renewal.requestedEndDate;
      policy.status = "active";

      await policy.save();

      renewal.status = "approved";
    } else {
      renewal.status = "rejected";
    }

    renewal.reviewedBy = req.user._id;
    renewal.reviewedAt = new Date();
    renewal.reviewNotes = validation.data.reviewNotes;

    await renewal.save();

    const approved = renewal.status === "approved";

    const message = approved
      ? "Your insurance policy renewal request has been approved. Your policy dates have been updated."
      : "Your insurance policy renewal request has been rejected. Please log in to Dopest Doc Healthcare to review the decision.";

    await notifyUser({
      userId: renewal.patient,
      event: `insurance-policy-renewal-${renewal.status}`,
      subject: `Insurance Policy Renewal ${approved ? "Approved" : "Rejected"} - Dopest Doc Healthcare`,
      message,
      smsMessage: message,
    });

    return res.status(200).json({
      success: true,
      message: `Insurance policy renewal ${renewal.status} successfully.`,
      renewal,
      policy,
    });
  } catch (error) {
    console.error("Review insurance policy renewal error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review insurance policy renewal.",
    });
  }
};
