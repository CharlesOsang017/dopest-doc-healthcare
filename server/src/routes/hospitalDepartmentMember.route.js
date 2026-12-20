import express from "express";
import {
  assignHospitalDepartmentMember,
  getHospitalDepartmentMembers,
  updateHospitalDepartmentMember,
  updateHospitalDepartmentMemberStatus,
} from "../controllers/hospitalDepartmentMember.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/:departmentId/members", assignHospitalDepartmentMember);

router.get("/:departmentId/members", getHospitalDepartmentMembers);

router.patch(
  "/:departmentId/members/:memberId",
  updateHospitalDepartmentMember,
);

router.patch(
  "/:departmentId/members/:memberId/status",
  updateHospitalDepartmentMemberStatus,
);

export default router;
