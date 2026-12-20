import express from "express";
import {
  createHospitalDepartment,
  getHospitalDepartments,
  getHospitalDepartmentDetails,
  updateHospitalDepartment,
  updateHospitalDepartmentStatus,
} from "../controllers/hospitalDepartment.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createHospitalDepartment);
router.get("/", getHospitalDepartments);
router.get("/:departmentId", getHospitalDepartmentDetails);
router.patch("/:departmentId", updateHospitalDepartment);
router.patch("/:departmentId/status", updateHospitalDepartmentStatus);

export default router;
