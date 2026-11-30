import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  adjustPharmacyInventory,
  getPharmacyInventoryHistory,
  getPharmacyInventoryStatistics,
} from "../controllers/pharmacyInventory.controller.js";

const router = express.Router();
router.get("/statistics", protect, getPharmacyInventoryStatistics);
router.patch("/:medicineId/adjust", protect, adjustPharmacyInventory);
router.get("/:medicineId/history", protect, getPharmacyInventoryHistory);

export default router;
