import express from "express";
import {
  createHospitalProfile,
  getMyHospitalProfile,
  updateHospitalProfile,
  approveHospitalLicense,
  rejectHospitalLicense,
  getPendingHospitalLicenses,
  getHospitalLicenseStatus,
} from "../controllers/hospitalProfile.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

// Hospital profile management
router.post("/", createHospitalProfile);
router.get("/my", getMyHospitalProfile);
router.patch("/my", updateHospitalProfile);

// Hospital license status
router.get("/my/license-status", getHospitalLicenseStatus);

// Admin hospital verification
router.get("/admin/pending", getPendingHospitalLicenses);
router.patch("/admin/:profileId/approve", approveHospitalLicense);
router.patch("/admin/:profileId/reject", rejectHospitalLicense);

export default router;
