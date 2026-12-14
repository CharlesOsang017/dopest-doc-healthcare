import express from "express";

import {
  acceptHomeCareBooking,
  cancelHomeCareBooking,
  completeHomeCareVisit,
  createHomeCareBooking,
  getMyHomeCareBookings,
  getProviderHomeCareBookings,
  rejectHomeCareBooking,
  startHomeCareVisit,
} from "../controllers/homeCareBooking.controller.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createHomeCareBooking);
router.get("/my", getMyHomeCareBookings);
router.get("/provider", getProviderHomeCareBookings);
router.patch("/:bookingId/accept", acceptHomeCareBooking);
router.patch("/:bookingId/reject", rejectHomeCareBooking);
router.patch("/:bookingId/start", startHomeCareVisit);
router.patch("/:bookingId/complete", completeHomeCareVisit);
router.patch("/:bookingId/cancel", cancelHomeCareBooking);
export default router;
