import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createLaboratoryOrder,
  getMyLaboratoryOrders,
  updateLaboratoryOrderStatus,
} from "../controllers/laboratoryOrder.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratoryOrder);
router.get("/my", protect, getMyLaboratoryOrders);
router.patch("/:orderId/status", protect, updateLaboratoryOrderStatus);
export default router;
