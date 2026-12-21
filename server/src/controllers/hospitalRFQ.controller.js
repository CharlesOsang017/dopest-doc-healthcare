import mongoose from "mongoose";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalDepartment from "../models/hospitalDepartment.model.js";
import HospitalRequestForQuotation from "../models/hospitalRequestForQuotation.model.js";
import HospitalSupplierQuotation from "../models/hospitalSupplierQuotation.model.js";
import HospitalRFQAudit from "../models/hospitalRFQAudit.model.js";
import {
  createHospitalRFQ,
  publishHospitalRFQ,
  submitHospitalQuotation,
  awardHospitalRFQQuotation,
} from "../services/hospitalRFQ.service.js";
import { getHospitalProcurementAccess } from "../services/hospitalProcurementAccess.service.js";
import SupplierProfile from "../models/supplierProfile.model.js";
import ChemistProfile from "../models/chemistProfile.model.js";

const sendError = (res, error, fallbackMessage) => {
  console.error(fallbackMessage, error);

  return res.status(error.status || 500).json({
    success: false,
    message: error.message || fallbackMessage,
    ...(error.errors ? { errors: error.errors } : {}),
  });
};

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

export const createHospitalRFQRequest = async (req, res) => {
  try {
    const rfq = await createHospitalRFQ({
      user: req.user,
      rfqData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Request for quotation created successfully.",
      rfq,
    });
  } catch (error) {
    return sendError(res, error, "Failed to create request for quotation.");
  }
};

export const getMyHospitalRFQs = async (req, res) => {
  try {
    const access = await getHospitalProcurementAccess({
      user: req.user,
      permission: "canViewOrders",
    });

    const filter = { hospital: access.hospitalId };

    if (!access.isHospitalOwner) {
      filter.department = { $in: access.departmentIds };
    }

    if (req.query.status) {
      const allowedStatuses = [
        "draft",
        "published",
        "closed",
        "awarded",
        "cancelled",
      ];

      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid RFQ status filter.",
        });
      }

      filter.status = req.query.status;
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20),
    );

    const [rfqs, total] = await Promise.all([
      HospitalRequestForQuotation.find(filter)
        .populate("department", "name")
        .populate("createdBy", "firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      HospitalRequestForQuotation.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: rfqs.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      rfqs,
    });
  } catch (error) {
    return sendError(res, error, "Failed to retrieve hospital RFQs.");
  }
};

export const getHospitalRFQDetails = async (req, res) => {
  try {
    const { rfqId } = req.params;

    if (!isValidObjectId(rfqId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid RFQ ID.",
      });
    }

    const rfq = await HospitalRequestForQuotation.findById(rfqId)
      .select("-invitedSuppliers -invitedPharmacies")
      .populate("hospital", "hospitalName")
      .populate("department", "name")
      .populate("createdBy", "firstName lastName email");

    if (!rfq) {
      return res.status(404).json({
        success: false,
        message: "Request for quotation not found.",
      });
    }

    // Supplier access
    if (req.user.role === "supplier") {
      const supplier = await SupplierProfile.findOne({
        user: req.user._id,
        verificationStatus: "verified",
        isAcceptingQuotations: true,
      });

      if (!supplier) {
        return res.status(403).json({
          success: false,
          message:
            "Your supplier profile is not verified or accepting quotations.",
        });
      }

      const eligible =
        rfq.isOpenInvitation ||
        (await HospitalRequestForQuotation.exists({
          _id: rfq._id,
          invitedSuppliers: supplier._id,
        }));

      if (
        !eligible ||
        rfq.status !== "published" ||
        rfq.closingAt <= new Date()
      ) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this RFQ.",
        });
      }

      return res.status(200).json({
        success: true,
        rfq,
      });
    }

    // Pharmacy access
    if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
        isVerified: true,
        isAcceptingOrders: true,
      });

      if (!pharmacy) {
        return res.status(403).json({
          success: false,
          message: "Your pharmacy profile is not verified or accepting orders.",
        });
      }

      const eligible =
        rfq.isOpenInvitation ||
        (await HospitalRequestForQuotation.exists({
          _id: rfq._id,
          invitedPharmacies: pharmacy._id,
        }));

      if (
        !eligible ||
        rfq.status !== "published" ||
        rfq.closingAt <= new Date()
      ) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this RFQ.",
        });
      }

      return res.status(200).json({
        success: true,
        rfq,
      });
    }

    // Hospital owner and department staff access
    const access = await getHospitalProcurementAccess({
      user: req.user,
      hospitalId: rfq.hospital._id,
      departmentId: rfq.department?._id || null,
      permission: "canViewOrders",
    });

    if (!access.isHospitalOwner && !rfq.department) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this RFQ.",
      });
    }

    return res.status(200).json({
      success: true,
      rfq,
    });
  } catch (error) {
    return sendError(res, error, "Failed to retrieve RFQ details.");
  }
};

export const getHospitalRFQAuditHistory = async (req, res) => {
  try {
    const { rfqId } = req.params;

    if (!isValidObjectId(rfqId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid RFQ ID.",
      });
    }

    const rfq = await HospitalRequestForQuotation.findById(rfqId).select(
      "hospital department",
    );

    if (!rfq) {
      return res.status(404).json({
        success: false,
        message: "Request for quotation not found.",
      });
    }

    await getHospitalProcurementAccess({
      user: req.user,
      hospitalId: rfq.hospital,
      departmentId: rfq.department || null,
      permission: "canViewOrders",
    });

    const history = await HospitalRFQAudit.find({ rfq: rfq._id })
      .populate("performedBy", "firstName lastName email role")
      .populate("quotation", "quotationNumber totalAmount status")
      .sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: history.length,
      history,
    });
  } catch (error) {
    return sendError(res, error, "Failed to retrieve RFQ audit history.");
  }
};

export const publishHospitalRFQRequest = async (req, res) => {
  try {
    const rfq = await publishHospitalRFQ({
      user: req.user,
      rfqId: req.params.rfqId,
    });

    return res.status(200).json({
      success: true,
      message: "Request for quotation published successfully.",
      rfq,
    });
  } catch (error) {
    return sendError(res, error, "Failed to publish request for quotation.");
  }
};

export const getAvailableHospitalRFQs = async (req, res) => {
  try {
    let providerFilter;

    if (req.user.role === "supplier") {
      const supplier = await SupplierProfile.findOne({
        user: req.user._id,
        verificationStatus: "verified",
        isAcceptingQuotations: true,
      }).select("_id");

      if (!supplier) {
        return res.status(403).json({
          success: false,
          message:
            "You must have a verified supplier profile accepting quotations.",
        });
      }

      providerFilter = {
        $or: [{ isOpenInvitation: true }, { invitedSuppliers: supplier._id }],
      };
    } else if (req.user.role === "chemist") {
      const pharmacy = await ChemistProfile.findOne({
        user: req.user._id,
        isVerified: true,
        isAcceptingOrders: true,
      }).select("_id");

      if (!pharmacy) {
        return res.status(403).json({
          success: false,
          message:
            "You must have a verified pharmacy profile accepting orders.",
        });
      }

      providerFilter = {
        $or: [{ isOpenInvitation: true }, { invitedPharmacies: pharmacy._id }],
      };
    } else {
      return res.status(403).json({
        success: false,
        message:
          "Only verified suppliers and pharmacies can view available RFQs.",
      });
    }

    const now = new Date();

    const filter = {
      status: "published",
      closingAt: { $gt: now },
      ...providerFilter,
    };

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20),
    );

    const [rfqs, total] = await Promise.all([
      HospitalRequestForQuotation.find(filter)
        .select("-invitedSuppliers -invitedPharmacies")
        .populate("hospital", "hospitalName")
        .populate("department", "name")
        .sort({ closingAt: 1 })
        .skip((page - 1) * limit)
        .limit(limit),

      HospitalRequestForQuotation.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: rfqs.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      rfqs,
    });
  } catch (error) {
    return sendError(res, error, "Failed to retrieve available hospital RFQs.");
  }
};

export const submitHospitalQuotationRequest = async (req, res) => {
  try {
    const quotation = await submitHospitalQuotation({
      user: req.user,
      rfqId: req.params.rfqId,
      quotationData: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Quotation submitted successfully.",
      quotation,
    });
  } catch (error) {
    return sendError(res, error, "Failed to submit quotation.");
  }
};

export const compareHospitalRFQQuotations = async (req, res) => {
  try {
    const { rfqId } = req.params;

    if (!isValidObjectId(rfqId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid RFQ ID.",
      });
    }

    const rfq = await HospitalRequestForQuotation.findById(rfqId).select(
      "hospital department rfqNumber title currency status",
    );

    if (!rfq) {
      return res.status(404).json({
        success: false,
        message: "Request for quotation not found.",
      });
    }

    const access = await getHospitalProcurementAccess({
      user: req.user,
      hospitalId: rfq.hospital,
      departmentId: rfq.department || null,
      permission: "canViewOrders",
    });

    if (!access.isHospitalOwner && !rfq.department) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to compare these quotations.",
      });
    }

    const quotations = await HospitalSupplierQuotation.find({
      rfq: rfq._id,
      status: { $in: ["submitted", "shortlisted", "awarded"] },
    })
      .populate("supplier", "businessName contactPerson phone email")
      .populate("pharmacy", "pharmacyName contactPerson phone email")
      .populate("submittedBy", "firstName lastName email")
      .sort({ totalAmount: 1, submittedAt: 1 });

    return res.status(200).json({
      success: true,
      rfq: {
        id: rfq._id,
        rfqNumber: rfq.rfqNumber,
        title: rfq.title,
        currency: rfq.currency,
        status: rfq.status,
      },
      count: quotations.length,
      quotations,
    });
  } catch (error) {
    return sendError(res, error, "Failed to compare supplier quotations.");
  }
};

export const awardHospitalRFQQuotationRequest = async (req, res) => {
  try {
    const { rfqId, quotationId } = req.params;

    const quotation = await awardHospitalRFQQuotation({
      user: req.user,
      rfqId,
      quotationId,
    });

    return res.status(200).json({
      success: true,
      message:
        "Quotation awarded successfully. Competing quotations were rejected.",
      quotation,
    });
  } catch (error) {
    return sendError(res, error, "Failed to award quotation.");
  }
};
