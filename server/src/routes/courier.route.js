import express from "express";
import {
  createCourier,
  getAllCouriers,
  updateCourierStatus,
} from "../controllers/courier.controller.js";
import { protect, authorizeRoles } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, authorizeRoles("admin"));

router.post("/", createCourier);
router.get("/", getAllCouriers);
router.patch("/:courierId/status", updateCourierStatus);

export default router;
