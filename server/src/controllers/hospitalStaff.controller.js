import mongoose from "mongoose";
import User from "../models/user.model.js";
import HospitalProfile from "../models/hospitalProfile.model.js";
import HospitalStaff from "../models/hospitalStaff.model.js";
import HospitalDepartmentMember from "../models/hospitalDepartmentMember.model.js";

const isHospital = (req, res) => {
  if (req.user.role !== "hospital") {
    res.status(403).json({
      success: false,
      message: "Only hospital accounts can manage hospital staff.",
    });
    return false;
  }

  return true;
};

const validObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const validEmploymentStatus = (status) =>
  ["active", "suspended", "terminated"].includes(status);

const validEmploymentType = (type) =>
  ["permanent", "contract", "temporary", "part-time"].includes(type);

const getHospital = async (userId) =>
  HospitalProfile.findOne({ user: userId }).select("_id");

// REGISTER HOSPITAL STAFF
export const createHospitalStaff = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    if (!isHospital(req, res)) return;

    const {
      userId,
      jobTitle,
      staffNumber = "",
      employmentType = "permanent",
      hiredAt,
      notes = "",
    } = req.body;

    if (!validObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "A valid user ID is required.",
      });
    }

    if (
      typeof jobTitle !== "string" ||
      !jobTitle.trim() ||
      jobTitle.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid job title is required.",
      });
    }

    if (!validEmploymentType(employmentType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employment type.",
      });
    }

    if (
      typeof staffNumber !== "string" ||
      staffNumber.trim().length > 50 ||
      typeof notes !== "string" ||
      notes.length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff number or notes.",
      });
    }

    if (
      hiredAt !== undefined &&
      hiredAt !== null &&
      Number.isNaN(Date.parse(hiredAt))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid hiring date.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    let createdStaff;

    await session.withTransaction(async () => {
      const user = await User.findOne({
        _id: userId,
        isActive: true,
      })
        .select("_id name email role")
        .session(session);

      if (!user) {
        const error = new Error("Active user account not found.");
        error.status = 404;
        throw error;
      }

      // Only patient and existing staff accounts are eligible.
      if (!["patient", "staff"].includes(user.role)) {
        const error = new Error(
          "Only patient accounts or existing staff accounts can be registered as hospital staff.",
        );
        error.status = 400;
        throw error;
      }

      const staffRecords = await HospitalStaff.create(
        [
          {
            hospital: hospital._id,
            user: user._id,
            jobTitle: jobTitle.trim(),
            staffNumber: staffNumber.trim(),
            employmentType,
            hiredAt: hiredAt || null,
            notes: notes.trim(),
            createdBy: req.user._id,
          },
        ],
        { session },
      );

      createdStaff = staffRecords[0];

      // Promote patient accounts to the staff role.
      if (user.role === "patient") {
        const updatedUser = await User.updateOne(
          {
            _id: user._id,
            role: "patient",
            isActive: true,
          },
          {
            $set: { role: "staff" },
            $inc: { tokenVersion: 1 },
          },
          { session },
        );

        if (updatedUser.modifiedCount !== 1) {
          const error = new Error(
            "User role changed during staff registration. Please retry.",
          );
          error.status = 409;
          throw error;
        }
      }
    });

    await createdStaff.populate("user", "name email phone role");

    return res.status(201).json({
      success: true,
      message: "Hospital staff member registered successfully.",
      staff: createdStaff,
    });
  } catch (error) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];

      return res.status(409).json({
        success: false,
        message:
          field === "staffNumber"
            ? "This staff number is already registered at the hospital."
            : "This user is already registered as hospital staff.",
      });
    }

    console.error("Create hospital staff error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to register hospital staff.",
    });
  } finally {
    await session.endSession();
  }
};

// GET HOSPITAL STAFF
export const getHospitalStaff = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const filter = { hospital: hospital._id };

    if (req.query.status) {
      if (!validEmploymentStatus(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid employment status filter.",
        });
      }

      filter.employmentStatus = req.query.status;
    }

    const staff = await HospitalStaff.find(filter)
      .populate("user", "name email phone role")
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: staff.length,
      staff,
    });
  } catch (error) {
    console.error("Get hospital staff error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve hospital staff.",
    });
  }
};

// UPDATE STAFF EMPLOYMENT DETAILS
export const updateHospitalStaff = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { staffId } = req.params;
    const { jobTitle, staffNumber, employmentType, hiredAt, notes } = req.body;

    if (!validObjectId(staffId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff ID.",
      });
    }

    const updates = {};

    if (jobTitle !== undefined) {
      if (
        typeof jobTitle !== "string" ||
        !jobTitle.trim() ||
        jobTitle.trim().length > 150
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid job title.",
        });
      }

      updates.jobTitle = jobTitle.trim();
    }

    if (staffNumber !== undefined) {
      if (typeof staffNumber !== "string" || staffNumber.trim().length > 50) {
        return res.status(400).json({
          success: false,
          message: "Invalid staff number.",
        });
      }

      updates.staffNumber = staffNumber.trim();
    }

    if (employmentType !== undefined) {
      if (!validEmploymentType(employmentType)) {
        return res.status(400).json({
          success: false,
          message: "Invalid employment type.",
        });
      }

      updates.employmentType = employmentType;
    }

    if (hiredAt !== undefined) {
      if (hiredAt !== null && Number.isNaN(Date.parse(hiredAt))) {
        return res.status(400).json({
          success: false,
          message: "Invalid hiring date.",
        });
      }

      updates.hiredAt = hiredAt || null;
    }

    if (notes !== undefined) {
      if (typeof notes !== "string" || notes.length > 1000) {
        return res.status(400).json({
          success: false,
          message: "Invalid staff notes.",
        });
      }

      updates.notes = notes.trim();
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one employment field to update.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const staff = await HospitalStaff.findOneAndUpdate(
      {
        _id: staffId,
        hospital: hospital._id,
      },
      { $set: updates },
      { new: true, runValidators: true },
    ).populate("user", "name email phone role");

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Hospital staff record not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Hospital staff record updated successfully.",
      staff,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This staff number is already registered.",
      });
    }

    console.error("Update hospital staff error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update hospital staff.",
    });
  }
};

// UPDATE EMPLOYMENT STATUS
export const updateHospitalStaffStatus = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { staffId } = req.params;
    const { employmentStatus } = req.body;

    if (!validObjectId(staffId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff ID.",
      });
    }

    if (!validEmploymentStatus(employmentStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employment status.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const staff = await HospitalStaff.findOneAndUpdate(
      {
        _id: staffId,
        hospital: hospital._id,
      },
      { $set: { employmentStatus } },
      { new: true, runValidators: true },
    ).populate("user", "name email phone role");

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Hospital staff record not found.",
      });
    }

    // Deactivate department memberships when employment is not active.
    if (employmentStatus !== "active") {
      await HospitalDepartmentMember.updateMany(
        {
          hospital: hospital._id,
          user: staff.user._id,
        },
        { $set: { isActive: false } },
      );
    }

    return res.status(200).json({
      success: true,
      message: `Hospital staff ${employmentStatus} successfully.`,
      staff,
    });
  } catch (error) {
    console.error("Update hospital staff status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update hospital staff status.",
    });
  }
};

// PROMOTE EXISTING HOSPITAL EMPLOYEE TO STAFF ROLE
export const promoteHospitalEmployeeToStaff = async (req, res) => {
  try {
    if (!isHospital(req, res)) return;

    const { staffId } = req.params;

    if (!validObjectId(staffId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff ID.",
      });
    }

    const hospital = await getHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found.",
      });
    }

    const staff = await HospitalStaff.findOne({
      _id: staffId,
      hospital: hospital._id,
      employmentStatus: "active",
    }).populate("user", "name email phone role");

    if (!staff) {
      return res.status(404).json({
        success: false,
        message: "Active hospital staff record not found.",
      });
    }

    if (staff.user.role === "staff") {
      return res.status(409).json({
        success: false,
        message: "This account already has the staff role.",
      });
    }

    if (staff.user.role !== "patient") {
      return res.status(400).json({
        success: false,
        message: "Only patient accounts can be promoted to staff.",
      });
    }

    const updatedUser = await User.findOneAndUpdate(
      {
        _id: staff.user._id,
        role: "patient",
        isActive: true,
      },
      {
        $set: { role: "staff" },
        $inc: { tokenVersion: 1 },
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("name email phone role");

    if (!updatedUser) {
      return res.status(409).json({
        success: false,
        message: "User account changed or is no longer active.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Hospital employee promoted to staff successfully.",
      user: updatedUser,
    });
  } catch (error) {
    console.error("Promote hospital employee error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to promote hospital employee.",
    });
  }
};
