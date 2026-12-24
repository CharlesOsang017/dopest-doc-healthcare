import Appointment from "../models/appointment.model.js";
import DoctorProfile from "../models/doctorProfile.model.js";
import MedicalRecord from "../models/medicalRecord.model.js";
import Prescription from "../models/prescription.model.js";
import User from "../models/user.model.js";
import { prescriptionSchema } from "../schemas.js";
import mongoose from "mongoose";
import { z } from "zod";
import generatePrescriptionPdf from "../utils/prescriptionPDF.js";
import { randomBytes, createHash } from "crypto";
import { notifyUser } from "../services/notificationDispatcher.service.js";

export const createPrescription = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can issue prescriptions.",
      });
    }

    const validation = prescriptionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription data.",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const doctorProfile = await DoctorProfile.findOne({
      user: req.user._id,
      licenseVerificationStatus: "verified",
    });

    if (!doctorProfile) {
      return res.status(403).json({
        success: false,
        message: "Your doctor profile must be verified.",
      });
    }

    const { patientId, appointmentId, medicalRecordId, items, notes } =
      validation.data;

    const patient = await User.findOne({
      _id: patientId,
      role: "patient",
      isActive: true,
    });

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Active patient not found.",
      });
    }

    let linkedAppointment = null;

    if (appointmentId) {
      linkedAppointment = await Appointment.findOne({
        _id: appointmentId,
        patient: patientId,
        doctor: req.user._id,
        status: "completed",
      });

      if (!linkedAppointment) {
        return res.status(400).json({
          success: false,
          message:
            "A completed appointment between this doctor and patient is required.",
        });
      }
    } else {
      linkedAppointment = await Appointment.findOne({
        patient: patientId,
        doctor: req.user._id,
        status: "completed",
      }).sort({
        appointmentDate: -1,
        startTime: -1,
        _id: -1,
      });
    }

    let linkedMedicalRecord = null;

    if (medicalRecordId) {
      linkedMedicalRecord = await MedicalRecord.findOne({
        _id: medicalRecordId,
        patient: patientId,
        doctor: req.user._id,
      });

      if (!linkedMedicalRecord) {
        return res.status(400).json({
          success: false,
          message: "Medical record does not belong to this doctor and patient.",
        });
      }
    }

    if (!linkedAppointment && !linkedMedicalRecord) {
      return res.status(400).json({
        success: false,
        message:
          "A completed appointment or an existing medical record is required.",
      });
    }

    const verificationCode = randomBytes(16).toString("base64url");

    const verificationCodeHash = createHash("sha256")
      .update(verificationCode)
      .digest("hex");

    const prescription = await Prescription.create({
      patient: patientId,
      doctor: req.user._id,
      appointment: linkedAppointment?._id || null,
      medicalRecord: linkedMedicalRecord?._id || null,
      items,
      notes: notes || "",
      verificationCodeHash,
    });

    // Notify the patient that a new prescription has been issued.
    void notifyUser({
      userId: patient._id,
      event: "prescription-issued",
      subject: "New Prescription Issued - Dopest Doc Healthcare",
      message: `Hello ${patient.name}, Dr. ${req.user.name} has issued a new prescription for you. Please log in to your Dopest Doc Healthcare account to review your prescription and medication instructions.`,
      smsMessage: `Dopest Doc: Dr. ${req.user.name} has issued a new prescription for you. Log in to your account to review it and your medication instructions.`,
    }).catch((error) => {
      console.error("Prescription issued notification error:", error.message);
    });

    return res.status(201).json({
      success: true,
      message: "Prescription issued successfully.",
      prescription,
      verificationCode,
    });
  } catch (error) {
    console.error("Create prescription error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to issue prescription.",
    });
  }
};

export const getMyPrescriptions = async (req, res) => {
  try {
    if (req.user.role !== "patient") {
      return res.status(403).json({
        success: false,
        message: "Only patients can view their prescriptions.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const skip = (page - 1) * limit;

    const filter = {
      patient: req.user._id,
    };

    if (req.query.status) {
      if (!["issued", "cancelled", "dispensed"].includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid prescription status.",
        });
      }

      filter.status = req.query.status;
    }

    const [prescriptions, total] = await Promise.all([
      Prescription.find(filter)
        .populate("doctor", "name")
        .populate("appointment", "appointmentDate startTime endTime status")
        .populate("medicalRecord", "recordType title recordedAt")
        .sort({ issuedAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Prescription.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      prescriptions,
    });
  } catch (error) {
    console.error("Get patient prescriptions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve prescriptions.",
    });
  }
};

export const getDoctorPrescriptions = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can view their prescription history.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const skip = (page - 1) * limit;

    const filter = {
      doctor: req.user._id,
    };

    if (req.query.status) {
      if (!["issued", "cancelled", "dispensed"].includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid prescription status.",
        });
      }

      filter.status = req.query.status;
    }

    const [prescriptions, total] = await Promise.all([
      Prescription.find(filter)
        .populate("patient", "name email phone")
        .populate("appointment", "appointmentDate startTime endTime status")
        .populate("medicalRecord", "recordType title recordedAt")
        .sort({ issuedAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Prescription.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      pageSize: limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      prescriptions,
    });
  } catch (error) {
    console.error("Get doctor prescriptions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve prescription history.",
    });
  }
};

export const getPrescriptionById = async (req, res) => {
  try {
    const { prescriptionId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription ID.",
      });
    }

    const prescription = await Prescription.findOne({
      _id: prescriptionId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    })
      .populate("patient", "name email phone")
      .populate("doctor", "name")
      .populate("appointment", "appointmentDate startTime endTime status")
      .populate("medicalRecord", "recordType title diagnosis recordedAt")
      .lean();

    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found.",
      });
    }

    return res.status(200).json({
      success: true,
      prescription,
    });
  } catch (error) {
    console.error("Get prescription by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve prescription.",
    });
  }
};

export const cancelPrescription = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can cancel prescriptions.",
      });
    }

    const { prescriptionId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription ID.",
      });
    }

    const validation = z
      .object({
        cancellationReason: z.string().trim().min(3).max(1000),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid cancellation information.",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const prescription = await Prescription.findOneAndUpdate(
      {
        _id: prescriptionId,
        doctor: req.user._id,
        status: "issued",
      },
      {
        $set: {
          status: "cancelled",
          cancelledAt: new Date(),
          cancellationReason: validation.data.cancellationReason,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!prescription) {
      const existingPrescription = await Prescription.exists({
        _id: prescriptionId,
        doctor: req.user._id,
      });

      if (!existingPrescription) {
        return res.status(404).json({
          success: false,
          message: "Prescription not found.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Only issued prescriptions can be cancelled.",
      });
    }

    // Notify the patient that the prescription has been cancelled.
    void (async () => {
      try {
        const patient = await User.findById(prescription.patient).select(
          "name",
        );

        if (!patient) {
          console.error(
            "Prescription cancellation notification skipped: patient not found.",
          );
          return;
        }

        await notifyUser({
          userId: patient._id,
          event: "prescription-cancelled",
          subject: "Prescription Cancelled - Dopest Doc Healthcare",
          message: `Hello ${patient.name}, Dr. ${req.user.name} has cancelled your prescription. Reason: ${prescription.cancellationReason}. Please contact your doctor if you need clarification.`,
          smsMessage: `Dopest Doc: Dr. ${req.user.name} has cancelled your prescription. Please log in to your account or contact your doctor for details.`,
        });
      } catch (notificationError) {
        console.error(
          "Prescription cancellation notification error:",
          notificationError.message,
        );
      }
    })();

    return res.status(200).json({
      success: true,
      message: "Prescription cancelled successfully.",
      prescription,
    });
  } catch (error) {
    console.error("Cancel prescription error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel prescription.",
    });
  }
};

export const getPrescriptionStatistics = async (req, res) => {
  try {
    if (!["doctor", "patient"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors and patients can view prescription statistics.",
      });
    }

    const filter =
      req.user.role === "doctor"
        ? { doctor: req.user._id }
        : { patient: req.user._id };

    const [total, issued, cancelled, dispensed] = await Promise.all([
      Prescription.countDocuments(filter),
      Prescription.countDocuments({ ...filter, status: "issued" }),
      Prescription.countDocuments({ ...filter, status: "cancelled" }),
      Prescription.countDocuments({ ...filter, status: "dispensed" }),
    ]);

    return res.status(200).json({
      success: true,
      statistics: {
        total,
        issued,
        cancelled,
        dispensed,
      },
    });
  } catch (error) {
    console.error("Get prescription statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve prescription statistics.",
    });
  }
};

export const downloadPrescriptionPdf = async (req, res) => {
  try {
    const { prescriptionId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(prescriptionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription ID.",
      });
    }

    const prescription = await Prescription.findOne({
      _id: prescriptionId,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    })
      .populate("patient", "name")
      .populate("doctor", "name")
      .lean();

    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found.",
      });
    }

    if (!["issued", "dispensed"].includes(prescription.status)) {
      return res.status(400).json({
        success: false,
        message: "Cancelled prescriptions cannot be downloaded.",
      });
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="prescription-${prescription._id}.pdf"`,
    );
    res.setHeader("Cache-Control", "private, no-store");

    generatePrescriptionPdf(prescription, res);
  } catch (error) {
    console.error("Download prescription PDF error:", error);

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: "Failed to generate prescription PDF.",
      });
    }

    res.destroy(error);
  }
};

export const verifyPrescription = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only authorized pharmacy accounts can verify prescriptions.",
      });
    }

    const validation = z
      .object({
        verificationCode: z.string().trim().min(10).max(100),
      })
      .strict()
      .safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "A valid verification code is required.",
      });
    }

    const verificationCodeHash = createHash("sha256")
      .update(validation.data.verificationCode)
      .digest("hex");

    const prescription = await Prescription.findOne({
      verificationCodeHash,
    })
      .populate("patient", "name")
      .populate("doctor", "name")
      .lean();

    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found.",
      });
    }

    if (prescription.status === "cancelled") {
      return res.status(200).json({
        success: true,
        valid: false,
        message: "This prescription has been cancelled.",
      });
    }

    if (prescription.status === "dispensed") {
      return res.status(200).json({
        success: true,
        valid: false,
        message: "This prescription has already been dispensed.",
      });
    }

    return res.status(200).json({
      success: true,
      valid: true,
      message: "Prescription is valid.",
      prescription: {
        id: prescription._id,
        patient: prescription.patient,
        doctor: prescription.doctor,
        items: prescription.items,
        issuedAt: prescription.issuedAt,
      },
    });
  } catch (error) {
    console.error("Verify prescription error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to verify prescription.",
    });
  }
};

export const dispensePrescription = async (req, res) => {
  try {
    if (req.user.role !== "chemist") {
      return res.status(403).json({
        success: false,
        message: "Only chemists can dispense prescriptions.",
      });
    }

    const schema = z.object({
      verificationCode: z
        .string()
        .trim()
        .min(1, "Verification code is required."),
    });

    const validation = schema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification code.",
        errors: validation.error.flatten(),
      });
    }

    const verificationCodeHash = createHash("sha256")
      .update(validation.data.verificationCode)
      .digest("hex");

    // Atomically dispense only prescriptions that are still issued.
    const prescription = await Prescription.findOneAndUpdate(
      {
        verificationCodeHash,
        status: "issued",
      },
      {
        $set: {
          status: "dispensed",
          dispensedAt: new Date(),
          dispensedBy: req.user._id,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    )
      .select("-verificationCodeHash")
      .populate("patient", "name")
      .populate("doctor", "name")
      .populate("dispensedBy", "name")
      .lean();

    if (!prescription) {
      const existingPrescription = await Prescription.findOne({
        verificationCodeHash,
      }).select("status");

      if (!existingPrescription) {
        return res.status(404).json({
          success: false,
          message: "Prescription not found.",
        });
      }

      if (existingPrescription.status === "cancelled") {
        return res.status(400).json({
          success: false,
          message: "Cancelled prescriptions cannot be dispensed.",
        });
      }

      if (existingPrescription.status === "dispensed") {
        return res.status(409).json({
          success: false,
          message: "This prescription has already been dispensed.",
        });
      }

      return res.status(409).json({
        success: false,
        message: "Unable to dispense this prescription.",
      });
    }

    // Notify the patient that the prescription has been dispensed.
    void notifyUser({
      userId: prescription.patient._id,
      event: "prescription-dispensed",
      subject: "Prescription Dispensed - Dopest Doc Healthcare",
      message: `Hello ${prescription.patient.name}, your prescription issued by Dr. ${prescription.doctor.name} has been successfully dispensed. Thank you for using Dopest Doc Healthcare.`,
      smsMessage: `Dopest Doc: Your prescription from Dr. ${prescription.doctor.name} has been dispensed successfully. Thank you for choosing Dopest Doc Healthcare.`,
    }).catch((error) => {
      console.error(
        "Prescription dispensed notification error:",
        error.message,
      );
    });

    return res.status(200).json({
      success: true,
      message: "Prescription dispensed successfully.",
      prescription,
    });
  } catch (error) {
    console.error("Dispense prescription error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to dispense prescription.",
    });
  }
};
