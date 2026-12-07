import express from "express";
import { protect } from "../middleware/auth.middleware.js";

import {
  cancelLaboratorySessionBooking,
  completeLaboratorySessionBooking,
  confirmLaboratorySessionBooking,
  createLaboratorySessionBooking,
  getLaboratoryIncomingSessionBookings,
  getLaboratorySessionBookingById,
  getLaboratorySessionBookingStats,
  getMyLaboratorySessionBookings,
  getMyLaboratorySessionBookingStats,
  rejectLaboratorySessionBooking,
} from "../controllers/laboratorySessionBooking.controller.js";

const router = express.Router();

router.post("/", protect, createLaboratorySessionBooking);
router.get("/my", protect, getMyLaboratorySessionBookings);
router.get("/laboratory/stats", protect, getLaboratorySessionBookingStats);
router.get("/my/stats", protect, getMyLaboratorySessionBookingStats);
router.patch("/:bookingId/cancel", protect, cancelLaboratorySessionBooking);
router.patch("/:bookingId/complete", protect, completeLaboratorySessionBooking);
router.get(
  "/laboratory/incoming",
  protect,
  getLaboratoryIncomingSessionBookings,
);
router.patch("/:bookingId/reject", protect, rejectLaboratorySessionBooking);
router.patch("/:bookingId/confirm", protect, confirmLaboratorySessionBooking);
router.get("/:bookingId", protect, getLaboratorySessionBookingById);
export default router;
