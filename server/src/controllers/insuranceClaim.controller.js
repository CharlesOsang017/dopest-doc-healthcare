import mongoose from "mongoose";
import InsuranceClaim from "../models/insuranceClaim.model.js";
import PatientInsurancePolicy from "../models/patientInsurancePolicy.model.js";
import { createInsuranceClaimSchema } from "../schemas.js";
import { reviewInsuranceClaimSchema } from "../schemas.js";
import uploadInsuranceDocumentToCloudinary from "../utils/uploadInsuranceDocumentToCloudinary.js";
import InsuranceProvider from "../models/insuranceProvider.model.js";
import Notification from "../models/notification.model.js";
import InsurancePlan from "../models/insurancePlan.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

const sendInsuranceClaimNotification = async ({
  req,
  recipient,
  sender = null,
  title,
  message,
  claimId,
}) => {
  try {
    const notification = await Notification.create({
      recipient,
      sender,
      type: "insurance-claim-update",
      title,
      message,
      relatedInsuranceClaim: claimId,
    });

    const io = req.app.get("io");

    if (io) {
      io.to(`user:${recipient.toString()}`).emit(
        "notification:insurance-claim-update",
        notification,
      );
    }

    await notifyUser({
      userId: recipient,
      event: "insurance-claim-update",
      subject: `${title} - Dopest Doc Healthcare`,
      message,
      smsMessage: message,
    });
  } catch (error) {
    console.error("Insurance claim notification error:", error);
  }
};

const addInsuranceClaimHistory = ({
  claim,
  action,
  performedBy = null,
  previousStatus = "",
  newStatus = "",
  amount = null,
  notes = "",
  reference = "",
}) => {
  claim.history.push({
    action,
    performedBy,
    previousStatus,
    newStatus,
    amount,
    notes,
    reference,
    createdAt: new Date(),
  });
};

export const createInsuranceClaim = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can submit insurance claims.",
      });
    }

    const validation = createInsuranceClaimSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const {
      policyId,
      claimType,
      description,
      serviceDate,
      claimedAmount,
      currency,
      notes,
    } = validation.data;

    if (!mongoose.Types.ObjectId.isValid(policyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance policy ID.",
      });
    }

    const policy = await PatientInsurancePolicy.findOne({
      _id: policyId,
      patient: req.user._id,
    });

    if (!policy) {
      return res.status(404).json({
        success: false,
        message: "Insurance policy not found.",
      });
    }

    if (policy.status !== "active") {
      return res.status(400).json({
        success: false,
        message: "Claims can only be submitted against active policies.",
      });
    }

    if (serviceDate < policy.startDate || serviceDate > policy.endDate) {
      return res.status(400).json({
        success: false,
        message: "Service date must fall within the policy coverage period.",
      });
    }

    const plan = await InsurancePlan.findById(policy.plan);

    if (!plan || !plan.isActive) {
      return res.status(400).json({
        success: false,
        message: "The insurance plan is unavailable or inactive.",
      });
    }

    if (currency.toUpperCase() !== plan.currency.toUpperCase()) {
      return res.status(400).json({
        success: false,
        message: `Claim currency must match the insurance plan currency (${plan.currency}).`,
      });
    }

    const existingApprovedClaims = await InsuranceClaim.find({
      policy: policy._id,
      status: { $in: ["approved", "partially-approved", "paid"] },
    }).select("approvedAmount");

    const usedCoverage = existingApprovedClaims.reduce(
      (total, existingClaim) => total + existingClaim.approvedAmount,
      0,
    );

    const remainingCoverage = Math.max(0, plan.coverageLimit - usedCoverage);

    if (claimedAmount > remainingCoverage) {
      return res.status(400).json({
        success: false,
        message: "Claim amount exceeds the remaining insurance coverage.",
        coverage: {
          coverageLimit: plan.coverageLimit,
          usedCoverage,
          remainingCoverage,
          requestedAmount: claimedAmount,
          currency: plan.currency,
        },
      });
    }

    const claimNumber = `CLM-${Date.now()}-${Math.floor(
      1000 + Math.random() * 9000,
    )}`;

    const claim = await InsuranceClaim.create({
      patient: req.user._id,
      policy: policy._id,
      provider: policy.provider,
      claimNumber,
      claimType,
      description,
      serviceDate,
      claimedAmount,
      currency,
      notes,
    });

    addInsuranceClaimHistory({
      claim,
      action: "submitted",
      performedBy: req.user._id,
      previousStatus: "",
      newStatus: "submitted",
      amount: claimedAmount,
      notes: "Insurance claim submitted.",
    });

    await claim.save();

    await sendInsuranceClaimNotification({
      req,
      recipient: req.user._id,
      title: "Insurance claim submitted",
      message: `Your insurance claim ${claim.claimNumber} was submitted successfully.`,
      claimId: claim._id,
    });

    const provider = await InsuranceProvider.findById(claim.provider).select(
      "accountUser",
    );

    if (provider?.accountUser) {
      await sendInsuranceClaimNotification({
        req,
        recipient: provider.accountUser,
        title: "New insurance claim received",
        message: `A new insurance claim ${claim.claimNumber} requires review.`,
        claimId: claim._id,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Insurance claim submitted successfully.",
      claim,
    });
  } catch (error) {
    console.error("Create insurance claim error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit insurance claim.",
    });
  }
};

export const getMyInsuranceClaims = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their insurance claims.",
      });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const filter = {
      patient: req.user._id,
    };

    if (req.query.status) {
      const allowedStatuses = [
        "submitted",
        "under-review",
        "approved",
        "partially-approved",
        "rejected",
        "paid",
        "cancelled",
      ];

      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid claim status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const [claims, total] = await Promise.all([
      InsuranceClaim.find(filter)
        .populate("policy", "policyNumber startDate endDate status")
        .populate("provider", "name logo contactEmail contactPhone")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),

      InsuranceClaim.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: claims.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      claims,
    });
  } catch (error) {
    console.error("Get patient insurance claims error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance claims.",
    });
  }
};

export const getInsuranceClaimById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const claim = await InsuranceClaim.findById(req.params.claimId)
      .populate("patient", "name email")
      .populate("policy", "policyNumber startDate endDate status")
      .populate("provider", "name logo contactEmail contactPhone")
      .populate("reviewedBy", "name email");

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (
      req.user.role !== "admin" &&
      claim.patient._id.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this claim.",
      });
    }

    return res.status(200).json({
      success: true,
      claim,
    });
  } catch (error) {
    console.error("Get insurance claim details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance claim.",
    });
  }
};

export const getPendingInsuranceClaims = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can access the claims queue.",
      });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const filter = {
      status: { $in: ["submitted", "under-review"] },
    };

    const [claims, total] = await Promise.all([
      InsuranceClaim.find(filter)
        .populate("patient", "name email")
        .populate("policy", "policyNumber")
        .populate("provider", "name")
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit),

      InsuranceClaim.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: claims.length,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      claims,
    });
  } catch (error) {
    console.error("Get pending insurance claims error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending insurance claims.",
    });
  }
};

export const reviewInsuranceClaim = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can review insurance claims.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const validation = reviewInsuranceClaimSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validation.error.flatten(),
      });
    }

    const { decision, approvedAmount, reviewNotes } = validation.data;

    const claim = await InsuranceClaim.findById(req.params.claimId);

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (!["submitted", "under-review"].includes(claim.status)) {
      return res.status(400).json({
        success: false,
        message: "This claim can no longer be reviewed.",
      });
    }

    if (decision !== "reject") {
      const policy = await PatientInsurancePolicy.findById(claim.policy);

      if (!policy) {
        return res.status(404).json({
          success: false,
          message: "Insurance policy associated with this claim was not found.",
        });
      }

      const plan = await InsurancePlan.findById(policy.plan);

      if (!plan || !plan.isActive) {
        return res.status(400).json({
          success: false,
          message: "The insurance plan is unavailable or inactive.",
        });
      }

      const existingApprovedClaims = await InsuranceClaim.find({
        _id: { $ne: claim._id },
        policy: policy._id,
        status: { $in: ["approved", "partially-approved", "paid"] },
      }).select("approvedAmount");

      const usedCoverage = existingApprovedClaims.reduce(
        (total, existingClaim) => total + existingClaim.approvedAmount,
        0,
      );

      const remainingCoverage = Math.max(0, plan.coverageLimit - usedCoverage);

      const amountToApprove =
        decision === "approve"
          ? (approvedAmount ?? claim.claimedAmount)
          : approvedAmount;

      if (amountToApprove > remainingCoverage) {
        return res.status(400).json({
          success: false,
          message: "Approved amount exceeds the remaining insurance coverage.",
          coverage: {
            coverageLimit: plan.coverageLimit,
            usedCoverage,
            remainingCoverage,
            requestedApprovalAmount: amountToApprove,
            currency: plan.currency,
          },
        });
      }
    }

    const previousStatus = claim.status;

    if (decision === "approve") {
      claim.status = "approved";
      claim.approvedAmount = approvedAmount ?? claim.claimedAmount;
    } else if (decision === "partially-approve") {
      if (approvedAmount >= claim.claimedAmount) {
        return res.status(400).json({
          success: false,
          message: "Approved amount must be less than the claimed amount.",
        });
      }

      claim.status = "partially-approved";
      claim.approvedAmount = approvedAmount;
    } else {
      claim.status = "rejected";
      claim.approvedAmount = 0;
    }

    addInsuranceClaimHistory({
      claim,
      action:
        claim.status === "approved"
          ? "approved"
          : claim.status === "partially-approved"
            ? "partially-approved"
            : "rejected",
      performedBy: req.user._id,
      previousStatus,
      newStatus: claim.status,
      amount: claim.approvedAmount,
      notes: reviewNotes,
    });

    claim.reviewedBy = req.user._id;
    claim.reviewedAt = new Date();
    claim.reviewNotes = reviewNotes;

    await claim.save();

    await sendInsuranceClaimNotification({
      req,
      recipient: claim.patient,
      sender: req.user._id,
      title:
        claim.status === "approved"
          ? "Insurance claim approved"
          : claim.status === "partially-approved"
            ? "Insurance claim partially approved"
            : "Insurance claim rejected",
      message:
        claim.status === "approved"
          ? `Your insurance claim ${claim.claimNumber} has been approved for ${claim.currency} ${claim.approvedAmount}.`
          : claim.status === "partially-approved"
            ? `Your insurance claim ${claim.claimNumber} has been partially approved for ${claim.currency} ${claim.approvedAmount}.`
            : `Your insurance claim ${claim.claimNumber} was rejected.`,
      claimId: claim._id,
    });

    return res.status(200).json({
      success: true,
      message: "Insurance claim reviewed successfully.",
      claim,
    });
  } catch (error) {
    console.error("Review insurance claim error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review insurance claim.",
    });
  }
};

export const cancelInsuranceClaim = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can cancel their insurance claims.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const claim = await InsuranceClaim.findOne({
      _id: req.params.claimId,
      patient: req.user._id,
    });

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (claim.status !== "submitted") {
      return res.status(400).json({
        success: false,
        message: "Only submitted claims can be cancelled.",
      });
    }

    const previousStatus = claim.status;

    claim.status = "cancelled";

    addInsuranceClaimHistory({
      claim,
      action: "cancelled",
      performedBy: req.user._id,
      previousStatus,
      newStatus: claim.status,
      notes: "Insurance claim cancelled by patient.",
    });

    await claim.save();

    // Notify the insurance provider.
    const provider = await InsuranceProvider.findById(claim.provider).select(
      "accountUser",
    );

    if (provider?.accountUser) {
      await sendInsuranceClaimNotification({
        req,
        recipient: provider.accountUser,
        sender: req.user._id,
        title: "Insurance Claim Cancelled",
        message:
          "A patient has cancelled an insurance claim. Please log in to Dopest Doc Healthcare to review the update.",
        claimId: claim._id,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Insurance claim cancelled successfully.",
      claim,
    });
  } catch (error) {
    console.error("Cancel insurance claim error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel insurance claim.",
    });
  }
};

export const markInsuranceClaimAsPaid = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can confirm claim payments.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const claim = await InsuranceClaim.findById(req.params.claimId);

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (!["approved", "partially-approved"].includes(claim.status)) {
      return res.status(400).json({
        success: false,
        message: "Only approved claims can be marked as paid.",
      });
    }

    const previousStatus = claim.status;

    claim.status = "paid";
    claim.paidAt = new Date();

    addInsuranceClaimHistory({
      claim,
      action: "payment-confirmed",
      performedBy: req.user._id,
      previousStatus,
      newStatus: claim.status,
      amount: claim.approvedAmount,
      notes: "Insurance claim payment confirmed.",
    });

    await claim.save();

    await sendInsuranceClaimNotification({
      req,
      recipient: claim.patient,
      sender: req.user._id,
      title: "Insurance claim payment confirmed",
      message: `Payment has been confirmed for your insurance claim ${claim.claimNumber}.`,
      claimId: claim._id,
    });

    return res.status(200).json({
      success: true,
      message: "Insurance claim marked as paid successfully.",
      claim,
    });
  } catch (error) {
    console.error("Mark insurance claim as paid error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update insurance claim payment status.",
    });
  }
};

export const uploadInsuranceClaimDocument = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can upload claim documents.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const { documentType } = req.body;

    if (!["receipt", "invoice", "medical-report"].includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid document type.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload a document.",
      });
    }

    const claim = await InsuranceClaim.findOne({
      _id: req.params.claimId,
      patient: req.user._id,
    });

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (["paid", "cancelled", "rejected"].includes(claim.status)) {
      return res.status(400).json({
        success: false,
        message: "Documents cannot be uploaded to this claim.",
      });
    }

    const uploadedDocument = await uploadInsuranceDocumentToCloudinary(
      req.file.buffer,
      `dopest-doc/insurance-claims/${claim._id}`,
    );
    claim.documents.push({
      documentType,
      url: uploadedDocument.secure_url,
      publicId: uploadedDocument.public_id,
      format: uploadedDocument.format || "",
    });

    addInsuranceClaimHistory({
      claim,
      action: "document-uploaded",
      performedBy: req.user._id,
      previousStatus: claim.status,
      newStatus: claim.status,
      notes: `${documentType} document uploaded.`,
      reference: uploadedDocument.public_id,
    });

    await claim.save();

    return res.status(201).json({
      success: true,
      message: "Insurance claim document uploaded successfully.",
      documents: claim.documents,
    });
  } catch (error) {
    console.error("Insurance claim document upload error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to upload insurance claim document.",
    });
  }
};

export const getProviderInsuranceClaims = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only assigned insurance provider accounts can access claims.",
      });
    }

    const provider = await InsuranceProvider.findOne({
      accountUser: req.user._id,
      isActive: true,
    });

    if (!provider) {
      return res.status(403).json({
        success: false,
        message:
          "Your account is not assigned to an active insurance provider.",
      });
    }

    const { page = 1, limit = 20, status } = req.query;
    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(50, Math.max(1, Number(limit) || 20));

    const filter = { provider: provider._id };

    if (
      status &&
      [
        "submitted",
        "under-review",
        "approved",
        "partially-approved",
        "rejected",
        "paid",
        "cancelled",
      ].includes(status)
    ) {
      filter.status = status;
    }

    const [claims, total] = await Promise.all([
      InsuranceClaim.find(filter)
        .populate("patient", "name email phone")
        .populate("policy", "policyNumber startDate endDate status")
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber),

      InsuranceClaim.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      provider: {
        id: provider._id,
        name: provider.name,
      },
      claims,
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error("Get provider insurance claims error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve provider insurance claims.",
    });
  }
};

export const assessProviderInsuranceClaim = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only insurance provider accounts can assess claims.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const provider = await InsuranceProvider.findOne({
      accountUser: req.user._id,
      isActive: true,
    });

    if (!provider) {
      return res.status(403).json({
        success: false,
        message:
          "Your account is not assigned to an active insurance provider.",
      });
    }

    const claim = await InsuranceClaim.findOne({
      _id: req.params.claimId,
      provider: provider._id,
    });

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (!["submitted", "under-review"].includes(claim.status)) {
      return res.status(400).json({
        success: false,
        message: "This claim can no longer be assessed by the provider.",
      });
    }

    const { providerNotes = "" } = req.body;

    if (
      typeof providerNotes !== "string" ||
      providerNotes.trim().length > 2000
    ) {
      return res.status(400).json({
        success: false,
        message: "Provider notes must be a string of at most 2000 characters.",
      });
    }

    const previousStatus = claim.status;

    claim.status = "under-review";
    claim.providerReviewedBy = req.user._id;
    claim.providerReviewedAt = new Date();
    claim.providerNotes = providerNotes.trim();

    addInsuranceClaimHistory({
      claim,
      action: "provider-assessed",
      performedBy: req.user._id,
      previousStatus,
      newStatus: claim.status,
      notes: providerNotes.trim(),
    });

    await claim.save();

    await sendInsuranceClaimNotification({
      req,
      recipient: claim.patient,
      sender: req.user._id,
      title: "Insurance claim under review",
      message: `Your insurance claim ${claim.claimNumber} is now under review by your insurance provider.`,
      claimId: claim._id,
    });

    return res.status(200).json({
      success: true,
      message: "Insurance claim assessment recorded successfully.",
      claim,
    });
  } catch (error) {
    console.error("Provider insurance claim assessment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to assess insurance claim.",
    });
  }
};

export const recordInsuranceClaimSettlement = async (req, res) => {
  try {
    if (req.user.role !== "supplier") {
      return res.status(403).json({
        success: false,
        message: "Only insurance provider accounts can record settlements.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const provider = await InsuranceProvider.findOne({
      accountUser: req.user._id,
      isActive: true,
    });

    if (!provider) {
      return res.status(403).json({
        success: false,
        message:
          "Your account is not assigned to an active insurance provider.",
      });
    }

    const claim = await InsuranceClaim.findOne({
      _id: req.params.claimId,
      provider: provider._id,
    });

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    if (!["approved", "partially-approved"].includes(claim.status)) {
      return res.status(400).json({
        success: false,
        message: "Only approved claims can receive settlement records.",
      });
    }

    if (claim.settledAt) {
      return res.status(409).json({
        success: false,
        message: "A settlement has already been recorded for this claim.",
      });
    }

    const { settlementReference, settlementAmount } = req.body;

    if (
      typeof settlementReference !== "string" ||
      !settlementReference.trim() ||
      settlementReference.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid settlement reference is required.",
      });
    }

    const amount = Number(settlementAmount);

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > claim.approvedAmount
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Settlement amount must be positive and cannot exceed the approved amount.",
      });
    }

    claim.settlementReference = settlementReference.trim();
    claim.settlementAmount = amount;
    claim.settledAt = new Date();

    addInsuranceClaimHistory({
      claim,
      action: "settlement-recorded",
      performedBy: req.user._id,
      previousStatus: claim.status,
      newStatus: claim.status,
      amount,
      notes: "Insurance claim settlement recorded.",
      reference: settlementReference.trim(),
    });

    await claim.save();

    await sendInsuranceClaimNotification({
      req,
      recipient: claim.patient,
      sender: req.user._id,
      title: "Insurance claim settlement recorded",
      message: `A settlement of ${claim.currency} ${claim.settlementAmount} has been recorded for your insurance claim ${claim.claimNumber}.`,
      claimId: claim._id,
    });

    return res.status(200).json({
      success: true,
      message: "Insurance claim settlement recorded successfully.",
      claim,
    });
  } catch (error) {
    console.error("Record insurance claim settlement error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to record insurance claim settlement.",
    });
  }
};

export const getInsuranceClaimAnalytics = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can access insurance claim analytics.",
      });
    }

    const { startDate, endDate, providerId } = req.query;

    const filter = {};

    if (startDate || endDate) {
      filter.createdAt = {};

      if (startDate) {
        const start = new Date(startDate);

        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid start date.",
          });
        }

        start.setHours(0, 0, 0, 0);
        filter.createdAt.$gte = start;
      }

      if (endDate) {
        const end = new Date(endDate);

        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid end date.",
          });
        }

        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    if (providerId) {
      if (!mongoose.Types.ObjectId.isValid(providerId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid insurance provider ID.",
        });
      }

      filter.provider = new mongoose.Types.ObjectId(providerId);
    }

    const [totalClaims, statusBreakdown, financialSummary] = await Promise.all([
      InsuranceClaim.countDocuments(filter),

      InsuranceClaim.aggregate([
        { $match: filter },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      InsuranceClaim.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalClaimedAmount: { $sum: "$claimedAmount" },
            totalApprovedAmount: { $sum: "$approvedAmount" },
            totalPaidAmount: {
              $sum: {
                $cond: [{ $eq: ["$status", "paid"] }, "$approvedAmount", 0],
              },
            },
          },
        },
      ]),
    ]);

    const claimsByStatus = {
      submitted: 0,
      "under-review": 0,
      approved: 0,
      "partially-approved": 0,
      rejected: 0,
      paid: 0,
      cancelled: 0,
    };

    statusBreakdown.forEach((item) => {
      claimsByStatus[item._id] = item.count;
    });

    const financialTotals = financialSummary[0] || {
      totalClaimedAmount: 0,
      totalApprovedAmount: 0,
      totalPaidAmount: 0,
    };

    return res.status(200).json({
      success: true,
      filters: {
        startDate: startDate || null,
        endDate: endDate || null,
        providerId: providerId || null,
      },
      analytics: {
        totalClaims,
        claimsByStatus,
        financialSummary: financialTotals,
      },
    });
  } catch (error) {
    console.error("Get insurance claim analytics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance claim analytics.",
    });
  }
};

export const getInsuranceClaimHistory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.claimId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid insurance claim ID.",
      });
    }

    const claim = await InsuranceClaim.findById(req.params.claimId).populate(
      "history.performedBy",
      "name email",
    );

    if (!claim) {
      return res.status(404).json({
        success: false,
        message: "Insurance claim not found.",
      });
    }

    const isPatientOwner =
      req.user.role === "patient" &&
      claim.patient.toString() === req.user._id.toString();

    const isAdmin = req.user.role === "admin";

    let isAssignedProvider = false;

    if (req.user.role === "supplier") {
      const provider = await InsuranceProvider.findOne({
        accountUser: req.user._id,
        isActive: true,
      });

      isAssignedProvider =
        provider && claim.provider.toString() === provider._id.toString();
    }

    if (!isPatientOwner && !isAdmin && !isAssignedProvider) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this claim history.",
      });
    }

    return res.status(200).json({
      success: true,
      claimNumber: claim.claimNumber,
      history: claim.history.sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      ),
    });
  } catch (error) {
    console.error("Get insurance claim history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve insurance claim history.",
    });
  }
};
