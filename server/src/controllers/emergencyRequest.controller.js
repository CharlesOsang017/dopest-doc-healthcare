import mongoose from "mongoose";
import EmergencyRequest from "../models/emergencyRequest.model.js";
import EmergencyAvailability from "../models/emergencyAvailability.model.js";
import DoctorProfile from "../models/doctorProfile.model.js";
import PatientProfile from "../models/patientprofile.model.js";
import Notification from "../models/notification.model.js";
import { emergencyRequestSchema } from "../schemas.js";
import User from "../models/user.model.js";
import { notifyUser } from "../services/notificationDispatcher.service.js";

const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
  const earthRadiusKm = 6371;

  const toRadians = (degrees) => (degrees * Math.PI) / 180;

  const latitudeDifference = toRadians(lat2 - lat1);
  const longitudeDifference = toRadians(lon2 - lon1);

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(longitudeDifference / 2) ** 2;

  const centralAngle = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return earthRadiusKm * centralAngle;
};

export const findEligibleEmergencyDoctors = async (location) => {
  const availableDoctors = await EmergencyAvailability.find({
    isAvailable: true,
  }).select("doctor location serviceRadiusKm");

  if (!availableDoctors.length) {
    return [];
  }

  const doctorIds = availableDoctors.map((item) => item.doctor);

  const verifiedProfiles = await DoctorProfile.find({
    user: { $in: doctorIds },
    licenseVerificationStatus: "verified",
  }).select("user");

  const verifiedDoctorIds = new Set(
    verifiedProfiles.map((profile) => profile.user.toString()),
  );

  const patientCoordinates = location?.coordinates;

  const hasPatientCoordinates =
    typeof patientCoordinates?.latitude === "number" &&
    typeof patientCoordinates?.longitude === "number";

  const eligibleDoctors = availableDoctors.filter((availability) => {
    const doctorId = availability.doctor.toString();

    if (!verifiedDoctorIds.has(doctorId)) {
      return false;
    }

    const doctorLocation = availability.location || {};
    const doctorCoordinates = doctorLocation.coordinates;

    const hasDoctorCoordinates =
      typeof doctorCoordinates?.latitude === "number" &&
      typeof doctorCoordinates?.longitude === "number";

    // Use GPS distance when both locations have coordinates.
    if (hasPatientCoordinates && hasDoctorCoordinates) {
      const distance = calculateDistanceKm(
        patientCoordinates.latitude,
        patientCoordinates.longitude,
        doctorCoordinates.latitude,
        doctorCoordinates.longitude,
      );

      return distance <= availability.serviceRadiusKm;
    }

    // Fall back to county matching.
    const patientCounty = location?.county?.trim().toLowerCase();
    const doctorCounty = doctorLocation.county?.trim().toLowerCase();

    if (patientCounty && doctorCounty) {
      return patientCounty === doctorCounty;
    }

    // Fall back to city matching.
    const patientCity = location?.city?.trim().toLowerCase();
    const doctorCity = doctorLocation.city?.trim().toLowerCase();

    if (patientCity && doctorCity) {
      return patientCity === doctorCity;
    }

    return false;
  });

  const activeDoctors = await User.find({
    _id: {
      $in: eligibleDoctors.map((item) => item.doctor),
    },
    role: "doctor",
    isActive: true,
  }).select("_id");

  const activeDoctorIds = new Set(
    activeDoctors.map((doctor) => doctor._id.toString()),
  );

  return eligibleDoctors.filter((item) =>
    activeDoctorIds.has(item.doctor.toString()),
  );
};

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

    try {
      const eligibleDoctors = await findEligibleEmergencyDoctors(
        validation.data.location,
      );

      if (eligibleDoctors.length > 0) {
        const notificationMessage = `A patient needs emergency assistance. Severity: ${emergencyRequest.severity}. Please open Dopest Doc Healthcare to review and respond.`;

        const notifications = eligibleDoctors.map((doctor) => ({
          recipient: doctor.doctor,
          sender: req.user._id,
          type: "emergency-request",
          title: "New emergency request",
          message: `A patient needs emergency assistance. Severity: ${emergencyRequest.severity}.`,
          relatedEmergencyRequest: emergencyRequest._id,
        }));

        emergencyRequest.notifiedDoctors = eligibleDoctors.map(
          (doctor) => doctor.doctor,
        );

        await emergencyRequest.save();

        const createdNotifications =
          await Notification.insertMany(notifications);

        const io = req.app.get("io");

        if (io) {
          createdNotifications.forEach((notification) => {
            io.to(`user:${notification.recipient}`).emit(
              "notification:emergency-request",
              {
                notificationId: notification._id,
                type: notification.type,
                title: notification.title,
                message: notification.message,
                emergencyRequestId: emergencyRequest._id,
                createdAt: notification.createdAt,
              },
            );
          });
        }

        // Send SMS and email notifications to eligible doctors.
        await Promise.all(
          eligibleDoctors.map((doctor) =>
            notifyUser({
              userId: doctor.doctor,
              event: "emergency-request-created",
              subject: "New Emergency Request - Dopest Doc Healthcare",
              message: notificationMessage,
              smsMessage: notificationMessage,
            }),
          ),
        );
      }
    } catch (dispatchError) {
      console.error("Emergency provider dispatch error:", dispatchError);
    }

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

    try {
      const notificationMessage =
        "A patient has cancelled an emergency request that was sent to you.";

      const notifiedDoctors = emergencyRequest.notifiedDoctors || [];

      await Promise.all(
        notifiedDoctors.map(async (doctorId) => {
          const notification = await Notification.create({
            recipient: doctorId,
            sender: req.user._id,
            type: "emergency-update",
            title: "Emergency request cancelled",
            message: notificationMessage,
            relatedEmergencyRequest: emergencyRequest._id,
          });

          const io = req.app.get("io");

          if (io) {
            io.to(`user:${doctorId}`).emit("notification:emergency-update", {
              notificationId: notification._id,
              type: notification.type,
              title: notification.title,
              message: notification.message,
              emergencyRequestId: emergencyRequest._id,
              createdAt: notification.createdAt,
            });
          }

          await notifyUser({
            userId: doctorId,
            event: "emergency-request-cancelled",
            subject: "Emergency Request Cancelled - Dopest Doc Healthcare",
            message: notificationMessage,
            smsMessage: `Dopest Doc Healthcare: ${notificationMessage}`,
          });
        }),
      );
    } catch (notificationError) {
      console.error(
        "Emergency cancellation notification error:",
        notificationError,
      );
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

export const getAvailableEmergencyRequests = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can view available emergency requests.",
      });
    }

    const doctorProfile = await DoctorProfile.findOne({
      user: req.user._id,
      licenseVerificationStatus: "verified",
    });

    if (!doctorProfile) {
      return res.status(403).json({
        success: false,
        message: "Your professional license must be verified.",
      });
    }

    const availability = await EmergencyAvailability.findOne({
      doctor: req.user._id,
      isAvailable: true,
    });

    if (!availability) {
      return res.status(403).json({
        success: false,
        message: "Enable emergency availability to view requests.",
      });
    }

    const emergencyRequests = await EmergencyRequest.find({
      notifiedDoctors: req.user._id,
      status: "pending",
      "providerResponses.doctor": { $ne: req.user._id },
    })
      .populate("patient", "name phone")
      .sort({ severity: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: emergencyRequests.length,
      emergencyRequests,
    });
  } catch (error) {
    console.error("Get available emergency requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving emergency requests.",
    });
  }
};

export const acceptEmergencyRequest = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can accept emergency requests.",
      });
    }

    const { requestId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }

    const doctorProfile = await DoctorProfile.findOne({
      user: req.user._id,
      licenseVerificationStatus: "verified",
    });

    if (!doctorProfile) {
      return res.status(403).json({
        success: false,
        message: "Your professional license must be verified.",
      });
    }

    const availability = await EmergencyAvailability.findOne({
      doctor: req.user._id,
      isAvailable: true,
    });

    if (!availability) {
      return res.status(403).json({
        success: false,
        message: "Enable emergency availability before accepting requests.",
      });
    }

    const now = new Date();

    const emergencyRequest = await EmergencyRequest.findOneAndUpdate(
      {
        _id: requestId,
        notifiedDoctors: req.user._id,
        status: "pending",
        assignedDoctor: null,
        "providerResponses.doctor": { $ne: req.user._id },
      },
      {
        $set: {
          assignedDoctor: req.user._id,
          status: "accepted",
          acceptedAt: now,
          respondedAt: now,
        },
        $push: {
          providerResponses: {
            doctor: req.user._id,
            response: "accepted",
            message: "",
            respondedAt: now,
          },
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!emergencyRequest) {
      return res.status(409).json({
        success: false,
        message:
          "This emergency request is no longer available for acceptance, or you have already rejected it.",
      });
    }

    try {
      const notificationMessage =
        "A doctor has accepted your emergency request and will assist you. Please keep your phone available.";

      const notification = await Notification.create({
        recipient: emergencyRequest.patient,
        sender: req.user._id,
        type: "emergency-update",
        title: "Emergency request accepted",
        message: "A doctor has accepted your emergency request.",
        relatedEmergencyRequest: emergencyRequest._id,
      });

      const io = req.app.get("io");

      if (io) {
        io.to(`user:${emergencyRequest.patient}`).emit(
          "notification:emergency-update",
          {
            notificationId: notification._id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            emergencyRequestId: emergencyRequest._id,
            createdAt: notification.createdAt,
          },
        );
      }

      await notifyUser({
        userId: emergencyRequest.patient,
        event: "emergency-request-accepted",
        subject: "Emergency Request Accepted - Dopest Doc Healthcare",
        message: notificationMessage,
        smsMessage: notificationMessage,
      });
    } catch (notificationError) {
      console.error(
        "Emergency acceptance notification error:",
        notificationError,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Emergency request accepted successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Accept emergency request error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while accepting the emergency request.",
    });
  }
};

export const startEmergencyAssistance = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can start emergency assistance.",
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
        assignedDoctor: req.user._id,
        status: "accepted",
      },
      {
        $set: {
          status: "in-progress",
          startedAt: new Date(),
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
        message: "Emergency request not found or is not available to start.",
      });
    }

    try {
      const notificationMessage =
        "The assigned doctor has started assisting with your emergency.";

      const notification = await Notification.create({
        recipient: emergencyRequest.patient,
        sender: req.user._id,
        type: "emergency-update",
        title: "Emergency assistance started",
        message: notificationMessage,
        relatedEmergencyRequest: emergencyRequest._id,
      });

      const io = req.app.get("io");

      if (io) {
        io.to(`user:${emergencyRequest.patient}`).emit(
          "notification:emergency-update",
          {
            notificationId: notification._id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            emergencyRequestId: emergencyRequest._id,
            createdAt: notification.createdAt,
          },
        );
      }

      await notifyUser({
        userId: emergencyRequest.patient,
        event: "emergency-assistance-started",
        subject: "Emergency Assistance Started - Dopest Doc Healthcare",
        message: notificationMessage,
        smsMessage: `Dopest Doc Healthcare: ${notificationMessage}`,
      });
    } catch (notificationError) {
      console.error("Emergency start notification error:", notificationError);
    }

    return res.status(200).json({
      success: true,
      message: "Emergency assistance started successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Start emergency assistance error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while starting emergency assistance.",
    });
  }
};

export const resolveEmergencyRequest = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can resolve emergency requests.",
      });
    }

    const { requestId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }

    const now = new Date();

    const emergencyRequest = await EmergencyRequest.findOneAndUpdate(
      {
        _id: requestId,
        assignedDoctor: req.user._id,
        status: "in-progress",
      },
      {
        $set: {
          status: "resolved",
          resolvedAt: now,
          respondedAt: now,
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
        message: "Emergency request not found or is not currently in progress.",
      });
    }

    try {
      const notificationMessage =
        "Your assigned doctor has marked your emergency request as resolved.";

      const notification = await Notification.create({
        recipient: emergencyRequest.patient,
        sender: req.user._id,
        type: "emergency-update",
        title: "Emergency request resolved",
        message: notificationMessage,
        relatedEmergencyRequest: emergencyRequest._id,
      });

      const io = req.app.get("io");

      if (io) {
        io.to(`user:${emergencyRequest.patient}`).emit(
          "notification:emergency-update",
          {
            notificationId: notification._id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            emergencyRequestId: emergencyRequest._id,
            createdAt: notification.createdAt,
          },
        );
      }

      await notifyUser({
        userId: emergencyRequest.patient,
        event: "emergency-request-resolved",
        subject: "Emergency Request Resolved - Dopest Doc Healthcare",
        message: notificationMessage,
        smsMessage: `Dopest Doc Healthcare: ${notificationMessage}`,
      });
    } catch (notificationError) {
      console.error(
        "Emergency resolution notification error:",
        notificationError,
      );
    }

    return res.status(200).json({
      success: true,
      message: "Emergency request resolved successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Resolve emergency request error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while resolving the emergency request.",
    });
  }
};

export const getMyAssignedEmergencyRequests = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access assigned emergency requests.",
      });
    }

    const filter = {
      assignedDoctor: req.user._id,
    };

    if (req.query.status) {
      const allowedStatuses = ["accepted", "in-progress", "resolved"];

      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid emergency request status.",
        });
      }

      filter.status = req.query.status;
    }

    const emergencyRequests = await EmergencyRequest.find(filter)
      .populate("patient", "name email phone")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: emergencyRequests.length,
      emergencyRequests,
    });
  } catch (error) {
    console.error("Get assigned emergency requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve assigned emergency requests.",
    });
  }
};

export const getMyEmergencyRequestStats = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access emergency request statistics.",
      });
    }

    const stats = await EmergencyRequest.aggregate([
      {
        $match: {
          assignedDoctor: new mongoose.Types.ObjectId(req.user._id.toString()),
        },
      },
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },

          acceptedRequests: {
            $sum: {
              $cond: [{ $eq: ["$status", "accepted"] }, 1, 0],
            },
          },

          inProgressRequests: {
            $sum: {
              $cond: [{ $eq: ["$status", "in-progress"] }, 1, 0],
            },
          },

          resolvedRequests: {
            $sum: {
              $cond: [{ $eq: ["$status", "resolved"] }, 1, 0],
            },
          },

          averageResponseTimeMs: {
            $avg: {
              $cond: [
                { $ne: ["$acceptedAt", null] },
                { $subtract: ["$acceptedAt", "$createdAt"] },
                null,
              ],
            },
          },

          averageResolutionTimeMs: {
            $avg: {
              $cond: [
                { $ne: ["$resolvedAt", null] },
                { $subtract: ["$resolvedAt", "$createdAt"] },
                null,
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalRequests: 1,
          acceptedRequests: 1,
          inProgressRequests: 1,
          resolvedRequests: 1,
          averageResponseTimeMs: {
            $ifNull: ["$averageResponseTimeMs", 0],
          },
          averageResolutionTimeMs: {
            $ifNull: ["$averageResolutionTimeMs", 0],
          },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      stats: stats[0] || {
        totalRequests: 0,
        acceptedRequests: 0,
        inProgressRequests: 0,
        resolvedRequests: 0,
        averageResponseTimeMs: 0,
        averageResolutionTimeMs: 0,
      },
    });
  } catch (error) {
    console.error("Get emergency request stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve emergency request statistics.",
    });
  }
};

export const rejectEmergencyRequest = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can reject emergency requests.",
      });
    }

    const { requestId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid emergency request ID.",
      });
    }

    const { message = "" } = req.body || {};

    if (typeof message !== "string" || message.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Rejection message must be 1000 characters or fewer.",
      });
    }

    const emergencyRequest = await EmergencyRequest.findOneAndUpdate(
      {
        _id: requestId,
        notifiedDoctors: req.user._id,
        status: "pending",
        "providerResponses.doctor": { $ne: req.user._id },
      },
      {
        $push: {
          providerResponses: {
            doctor: req.user._id,
            response: "rejected",
            message: message.trim(),
            respondedAt: new Date(),
          },
        },
      },
      { new: true, runValidators: true },
    );

    if (!emergencyRequest) {
      return res.status(409).json({
        success: false,
        message:
          "This request is unavailable, already assigned, or you have already responded.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Emergency request declined successfully.",
      emergencyRequest,
    });
  } catch (error) {
    console.error("Reject emergency request error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject emergency request.",
    });
  }
};

export const getMyEmergencyProviderResponses = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access their emergency responses.",
      });
    }

    const emergencyRequests = await EmergencyRequest.find({
      "providerResponses.doctor": req.user._id,
    })
      .select(
        "emergencyType severity description location status providerResponses createdAt",
      )
      .sort({ createdAt: -1 })
      .lean();

    const responses = emergencyRequests.flatMap((request) =>
      request.providerResponses
        .filter(
          (response) => response.doctor.toString() === req.user._id.toString(),
        )
        .map((response) => ({
          emergencyRequestId: request._id,
          emergencyType: request.emergencyType,
          severity: request.severity,
          description: request.description,
          location: request.location,
          requestStatus: request.status,
          response: response.response,
          message: response.message,
          respondedAt: response.respondedAt,
          createdAt: request.createdAt,
        })),
    );

    return res.status(200).json({
      success: true,
      count: responses.length,
      responses,
    });
  } catch (error) {
    console.error("Get emergency provider responses error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve emergency provider responses.",
    });
  }
};
