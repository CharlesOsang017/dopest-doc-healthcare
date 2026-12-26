import cloudinary from "../config/cloudinary.js";
import DoctorProfile from "../models/doctorProfile.model.js";
import { doctorProfileSchema, rejectionSchema } from "../schemas.js";
import { calculateDoctorProfileCompletion } from "../utils/profileCompletion.js";
import uploadToCloudinary from "../utils/uploadToCloudinary.js";
import Appointment from "../models/appointment.model.js";
import DoctorAvailability from "../models/doctorAvailability.model.js";

export const createDoctorProfile = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can create doctor profiles.",
      });
    }

    const validation = doctorProfileSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor profile information.",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const existingProfile = await DoctorProfile.findOne({
      user: req.user._id,
    });

    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: "Doctor profile already exists.",
      });
    }

    const { coordinates, address, ...profileData } = validation.data;

    const profile = new DoctorProfile({
      user: req.user._id,
      ...profileData,
      ...(address && { address }),
      ...(coordinates && {
        location: {
          type: "Point",
          coordinates: [coordinates.longitude, coordinates.latitude],
        },
      }),
    });

    profile.profileCompleted = calculateDoctorProfileCompletion(profile);

    await profile.save();

    return res.status(201).json({
      success: true,
      message: "Doctor profile created successfully.",
      profile,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This medical license number is already registered.",
      });
    }

    console.error("Doctor profile creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while creating the doctor profile.",
    });
  }
};

export const getDoctorProfile = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can access this profile.",
      });
    }

    const profile = await DoctorProfile.findOne({
      user: req.user._id,
    }).populate("user", "name email phone");

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      profile,
    });
  } catch (error) {
    console.error("Get doctor profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving the doctor profile.",
    });
  }
};

export const updateDoctorProfile = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can update doctor profiles.",
      });
    }

    const updateSchema = doctorProfileSchema.partial();

    const validation = updateSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor profile information.",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please provide at least one field to update.",
      });
    }

    const profile = await DoctorProfile.findOne({
      user: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    const { coordinates, address, ...profileData } = validation.data;

    // Reset verification if the doctor changes their license number.
    if (
      profileData.licenseNumber &&
      profileData.licenseNumber !== profile.licenseNumber
    ) {
      profile.licenseVerificationStatus = "pending";
      profile.licenseVerifiedAt = null;
      profile.licenseVerifiedBy = null;
      profile.licenseRejectionReason = "";
    }

    // Update ordinary profile fields.
    Object.assign(profile, profileData);

    // Merge address fields without deleting existing address information.
    if (address) {
      profile.address = {
        ...(profile.address?.toObject?.() || profile.address || {}),
        ...address,
      };
    }

    // Update GeoJSON only when new coordinates are supplied.
    // Existing coordinates remain unchanged during address-only updates.
    if (coordinates) {
      profile.location = {
        type: "Point",
        coordinates: [coordinates.longitude, coordinates.latitude],
      };
    }

    profile.profileCompleted = calculateDoctorProfileCompletion(profile);

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Doctor profile updated successfully.",
      profile,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This medical license number is already registered.",
      });
    }

    console.error("Doctor profile update error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while updating the doctor profile.",
    });
  }
};

export const uploadDoctorProfilePhoto = async (req, res) => {
  let uploadedImage;

  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can upload profile photos.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select an image to upload.",
      });
    }

    const profile = await DoctorProfile.findOne({
      user: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    // Upload the new image.
    uploadedImage = await uploadToCloudinary(
      req.file.buffer,
      "dopest-doc/doctor-profiles",
    );

    // Keep the previous image ID.
    const previousPublicId = profile.profilePhotoPublicId;

    // Save the new image information.
    profile.profilePhoto = uploadedImage.secure_url;
    profile.profilePhotoPublicId = uploadedImage.public_id;

    await profile.save();

    // Delete the previous image after successful database save.
    if (previousPublicId) {
      try {
        await cloudinary.uploader.destroy(previousPublicId);
      } catch (deleteError) {
        console.error(
          "Previous doctor profile photo deletion error:",
          deleteError,
        );
      }
    }

    return res.status(200).json({
      success: true,
      message: "Doctor profile photo uploaded successfully.",
      profilePhoto: profile.profilePhoto,
      profilePhotoPublicId: profile.profilePhotoPublicId,
    });
  } catch (error) {
    // Clean up the new image if the database save fails.
    if (uploadedImage?.public_id) {
      try {
        await cloudinary.uploader.destroy(uploadedImage.public_id);
      } catch (cleanupError) {
        console.error("Cloudinary cleanup error:", cleanupError);
      }
    }

    console.error("Doctor profile photo upload error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while uploading the doctor profile photo.",
    });
  }
};

export const deleteDoctorProfilePhoto = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can delete profile photos.",
      });
    }

    const profile = await DoctorProfile.findOne({
      user: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    if (!profile.profilePhotoPublicId) {
      return res.status(404).json({
        success: false,
        message: "No profile photo found.",
      });
    }

    const result = await cloudinary.uploader.destroy(
      profile.profilePhotoPublicId,
    );

    if (result.result !== "ok" && result.result !== "not found") {
      return res.status(500).json({
        success: false,
        message: "Failed to delete profile photo.",
      });
    }

    profile.profilePhoto = "";
    profile.profilePhotoPublicId = "";

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Doctor profile photo deleted successfully.",
    });
  } catch (error) {
    console.error("Doctor profile photo deletion error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while deleting the doctor profile photo.",
    });
  }
};

export const approveDoctorLicense = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can verify doctor licenses.",
      });
    }

    const profile = await DoctorProfile.findById(req.params.profileId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    profile.licenseVerificationStatus = "verified";
    profile.licenseVerifiedAt = new Date();
    profile.licenseVerifiedBy = req.user._id;
    profile.licenseRejectionReason = "";

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Doctor license verified successfully.",
      profile,
    });
  } catch (error) {
    console.error("Doctor license approval error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while verifying the doctor license.",
    });
  }
};

export const rejectDoctorLicense = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can reject doctor licenses.",
      });
    }

    const validation = rejectionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid rejection reason.",
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const profile = await DoctorProfile.findById(req.params.profileId);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    profile.licenseVerificationStatus = "rejected";
    profile.licenseVerifiedAt = null;
    profile.licenseVerifiedBy = null;
    profile.licenseRejectionReason = validation.data.reason;

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Doctor license rejected successfully.",
      profile,
    });
  } catch (error) {
    console.error("Doctor license rejection error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while rejecting the doctor license.",
    });
  }
};

export const getPendingDoctorLicenses = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only administrators can view pending doctor licenses.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    const [profiles, total] = await Promise.all([
      DoctorProfile.find({
        licenseVerificationStatus: "pending",
      })
        .populate("user", "name email phone")
        .select(
          "user specialization qualifications licenseNumber yearsOfExperience consultationFee bio languages profilePhoto licenseVerificationStatus createdAt",
        )
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit),

      DoctorProfile.countDocuments({
        licenseVerificationStatus: "pending",
      }),
    ]);

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      profiles,
    });
  } catch (error) {
    console.error("Pending doctor licenses error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving pending doctor licenses.",
    });
  }
};

export const getDoctorLicenseStatus = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can view their license status.",
      });
    }

    const profile = await DoctorProfile.findOne({
      user: req.user._id,
    }).select(
      "licenseNumber licenseVerificationStatus licenseVerifiedAt licenseRejectionReason",
    );

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      license: {
        licenseNumber: profile.licenseNumber,
        status: profile.licenseVerificationStatus || "pending",
        verifiedAt: profile.licenseVerifiedAt,
        rejectionReason: profile.licenseRejectionReason,
      },
    });
  } catch (error) {
    console.error("Doctor license status error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while retrieving license status.",
    });
  }
};

export const getPublicDoctors = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const skip = (page - 1) * limit;

    const {
      latitude,
      longitude,
      maxDistanceKm,
      specialization,
      minFee,
      maxFee,
      availableOn,
    } = req.query;

    const hasLatitude = latitude !== undefined;
    const hasLongitude = longitude !== undefined;

    if (hasLatitude !== hasLongitude) {
      return res.status(400).json({
        success: false,
        message:
          "Both latitude and longitude are required for location search.",
      });
    }

    let coordinates = null;
    let distanceLimitKm = null;

    if (hasLatitude && hasLongitude) {
      const lat = Number(latitude);
      const lng = Number(longitude);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid latitude or longitude.",
        });
      }

      coordinates = [lng, lat];

      distanceLimitKm =
        maxDistanceKm === undefined ? 25 : Number(maxDistanceKm);

      if (
        !Number.isFinite(distanceLimitKm) ||
        distanceLimitKm < 1 ||
        distanceLimitKm > 500
      ) {
        return res.status(400).json({
          success: false,
          message: "maxDistanceKm must be between 1 and 500.",
        });
      }
    } else if (maxDistanceKm !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Location coordinates are required when using maxDistanceKm.",
      });
    }

    let specializationRegex = null;

    if (specialization !== undefined) {
      if (
        typeof specialization !== "string" ||
        !specialization.trim() ||
        specialization.trim().length > 100
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Specialization must be a valid string of up to 100 characters.",
        });
      }

      const escapedSpecialization = specialization
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      specializationRegex = new RegExp(escapedSpecialization, "i");
    }

    const minimumFee = minFee === undefined ? null : Number(minFee);

    const maximumFee = maxFee === undefined ? null : Number(maxFee);

    if (
      (minimumFee !== null &&
        (!Number.isFinite(minimumFee) || minimumFee < 0)) ||
      (maximumFee !== null && (!Number.isFinite(maximumFee) || maximumFee < 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "Consultation fee filters must be valid non-negative numbers.",
      });
    }

    if (minimumFee !== null && maximumFee !== null && minimumFee > maximumFee) {
      return res.status(400).json({
        success: false,
        message: "minFee cannot be greater than maxFee.",
      });
    }

    // Validate the requested appointment date using Nairobi time.
    let requestedDate = null;
    let requestedDateObject = null;
    let requestedDay = null;

    const now = new Date();
    const nairobiNow = new Date(now.getTime() + 3 * 60 * 60 * 1000);
    const nairobiDate = nairobiNow.toISOString().slice(0, 10);
    const nairobiTime = nairobiNow.toISOString().slice(11, 16);

    if (availableOn !== undefined) {
      if (
        typeof availableOn !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(availableOn)
      ) {
        return res.status(400).json({
          success: false,
          message: "availableOn must use YYYY-MM-DD format.",
        });
      }

      requestedDateObject = new Date(`${availableOn}T00:00:00.000Z`);

      if (
        Number.isNaN(requestedDateObject.getTime()) ||
        requestedDateObject.toISOString().slice(0, 10) !== availableOn
      ) {
        return res.status(400).json({
          success: false,
          message: "availableOn is not a valid calendar date.",
        });
      }

      if (availableOn < nairobiDate) {
        return res.status(400).json({
          success: false,
          message: "availableOn must be today or a future date.",
        });
      }

      requestedDate = availableOn;

      const weekdays = [
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
      ];

      requestedDay = weekdays[requestedDateObject.getUTCDay()];
    }

    const basePipeline = [];

    if (coordinates) {
      basePipeline.push({
        $geoNear: {
          near: {
            type: "Point",
            coordinates,
          },
          key: "location",
          distanceField: "distanceMeters",
          maxDistance: distanceLimitKm * 1000,
          spherical: true,
          query: {
            licenseVerificationStatus: "verified",
          },
        },
      });
    } else {
      basePipeline.push({
        $match: {
          licenseVerificationStatus: "verified",
        },
      });
    }

    const profileFilters = {};

    if (specializationRegex) {
      profileFilters.specialization = specializationRegex;
    }

    if (minimumFee !== null || maximumFee !== null) {
      profileFilters.consultationFee = {};

      if (minimumFee !== null) {
        profileFilters.consultationFee.$gte = minimumFee;
      }

      if (maximumFee !== null) {
        profileFilters.consultationFee.$lte = maximumFee;
      }
    }

    if (Object.keys(profileFilters).length > 0) {
      basePipeline.push({
        $match: profileFilters,
      });
    }

    basePipeline.push(
      {
        $lookup: {
          from: "users",
          localField: "user",
          foreignField: "_id",
          as: "user",
        },
      },
      {
        $unwind: "$user",
      },
      {
        $match: {
          "user.isActive": true,
          "user.role": "doctor",
        },
      },
      {
        $sort: coordinates
          ? { distanceMeters: 1, _id: 1 }
          : { createdAt: -1, _id: 1 },
      },
    );

    const projection = {
      specialization: 1,
      qualifications: 1,
      yearsOfExperience: 1,
      consultationFee: 1,
      bio: 1,
      languages: 1,
      profilePhoto: 1,
      licenseVerificationStatus: 1,
      address: 1,
      location: 1,
      user: {
        _id: "$user._id",
        name: "$user.name",
      },
    };

    if (coordinates) {
      projection.distanceKm = {
        $divide: ["$distanceMeters", 1000],
      };
    }

    basePipeline.push({
      $project: projection,
    });

    let doctors = [];
    let total = 0;

    if (!requestedDate) {
      // Preserve database pagination for ordinary directory searches.
      const result = await DoctorProfile.aggregate([
        ...basePipeline,
        {
          $facet: {
            doctors: [{ $skip: skip }, { $limit: limit }],
            totalCount: [{ $count: "count" }],
          },
        },
      ]);

      doctors = result[0]?.doctors || [];
      total = result[0]?.totalCount?.[0]?.count || 0;
    } else {
      // Retrieve matching doctors before pagination so availability
      // filtering does not accidentally omit doctors with free slots.
      const candidates = await DoctorProfile.aggregate(basePipeline);

      if (candidates.length > 0) {
        const doctorIds = candidates.map((doctor) => doctor.user._id);

        const [availabilityRecords, bookedAppointments] = await Promise.all([
          DoctorAvailability.find({
            doctor: { $in: doctorIds },
            isAcceptingAppointments: true,
          })
            .select("doctor weeklySchedule slotDuration")
            .lean(),

          Appointment.find({
            doctor: { $in: doctorIds },
            appointmentDate: requestedDateObject,
            status: { $in: ["pending", "confirmed"] },
          })
            .select("doctor startTime endTime")
            .lean(),
        ]);

        const availabilityMap = new Map();

        for (const record of availabilityRecords) {
          availabilityMap.set(record.doctor.toString(), record);
        }

        const bookedSlotsMap = new Map();

        for (const appointment of bookedAppointments) {
          const doctorId = appointment.doctor.toString();

          if (!bookedSlotsMap.has(doctorId)) {
            bookedSlotsMap.set(doctorId, []);
          }

          bookedSlotsMap.get(doctorId).push({
            startTime: appointment.startTime,
            endTime: appointment.endTime,
          });
        }

        const toMinutes = (time) => {
          const [hours, minutes] = time.split(":").map(Number);
          return hours * 60 + minutes;
        };

        const toTimeString = (minutes) => {
          const hours = Math.floor(minutes / 60);
          const remainingMinutes = minutes % 60;

          return `${String(hours).padStart(2, "0")}:${String(
            remainingMinutes,
          ).padStart(2, "0")}`;
        };

        const currentNairobiMinutes = toMinutes(nairobiTime);

        const availableDoctors = [];

        for (const doctor of candidates) {
          const doctorId = doctor.user._id.toString();
          const availability = availabilityMap.get(doctorId);

          if (!availability) {
            continue;
          }

          const daySchedule = availability.weeklySchedule.find(
            (entry) => entry.day === requestedDay,
          );

          if (!daySchedule || !daySchedule.slots?.length) {
            continue;
          }

          const duration = availability.slotDuration || 30;
          const bookedSlots = bookedSlotsMap.get(doctorId) || [];
          const availableSlots = [];

          for (const workingSlot of daySchedule.slots) {
            const workingStart = toMinutes(workingSlot.startTime);
            const workingEnd = toMinutes(workingSlot.endTime);

            for (
              let slotStart = workingStart;
              slotStart + duration <= workingEnd;
              slotStart += duration
            ) {
              const slotEnd = slotStart + duration;

              // Do not return slots that have already started today.
              if (
                requestedDate === nairobiDate &&
                slotStart <= currentNairobiMinutes
              ) {
                continue;
              }

              const overlapsBooking = bookedSlots.some((booked) => {
                const bookedStart = toMinutes(booked.startTime);
                const bookedEnd = toMinutes(booked.endTime);

                return slotStart < bookedEnd && slotEnd > bookedStart;
              });

              if (!overlapsBooking) {
                availableSlots.push({
                  startTime: toTimeString(slotStart),
                  endTime: toTimeString(slotEnd),
                });
              }
            }
          }

          if (availableSlots.length > 0) {
            availableDoctors.push({
              ...doctor,
              availableSlots,
            });
          }
        }

        total = availableDoctors.length;
        doctors = availableDoctors.slice(skip, skip + limit);
      }
    }

    return res.status(200).json({
      success: true,
      total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      search: {
        specialization: specialization || null,
        minFee: minimumFee,
        maxFee: maximumFee,
        latitude: coordinates ? coordinates[1] : null,
        longitude: coordinates ? coordinates[0] : null,
        maxDistanceKm: distanceLimitKm,
        availableOn: requestedDate,
        availabilityTimeZone: requestedDate ? "Africa/Nairobi" : null,
      },
      doctors,
    });
  } catch (error) {
    console.error("Get public doctors error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve public doctors.",
    });
  }
};
