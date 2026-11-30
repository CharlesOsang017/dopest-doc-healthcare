import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createPharmacyMedicine,
  getMyPharmacyMedicines,
  getPublicPharmacyMedicines,
  updatePharmacyMedicine,
  updatePharmacyMedicineAvailability,
} from "../controllers/pharmacyMedicine.controller.js";

const router = express.Router();

router.post("/", protect, createPharmacyMedicine);
router.get("/my", protect, getMyPharmacyMedicines);
router.get("/public", getPublicPharmacyMedicines);
router.patch(
  "/:medicineId/availability",
  protect,
  updatePharmacyMedicineAvailability,
);
router.patch("/:medicineId", protect, updatePharmacyMedicine);
export default router;
