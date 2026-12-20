import express from "express";
import {
  createHospitalStaff,
  getHospitalStaff,
  promoteHospitalEmployeeToStaff,
  updateHospitalStaff,
  updateHospitalStaffStatus,
} from "../controllers/hospitalStaff.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createHospitalStaff);
router.get("/", getHospitalStaff);
router.patch("/:staffId", updateHospitalStaff);
router.patch("/:staffId/status", updateHospitalStaffStatus);

router.patch("/:staffId/promote-to-staff", promoteHospitalEmployeeToStaff);

export default router;
