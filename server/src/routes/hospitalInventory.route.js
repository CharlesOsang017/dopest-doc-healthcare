import express from "express";
import {
  createHospitalInventoryItemController,
  getHospitalInventoryItemsController,
  getHospitalInventoryItemByIdController,
  updateHospitalInventoryItemController,
  recordHospitalInventoryMovementController,
  getHospitalInventoryMovementsController,
  getHospitalLowStockSuggestionsController,
} from "../controllers/hospitalInventory.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/low-stock-suggestions", getHospitalLowStockSuggestionsController);

router.post("/", createHospitalInventoryItemController);
router.get("/", getHospitalInventoryItemsController);
router.get("/:inventoryItemId", getHospitalInventoryItemByIdController);
router.patch("/:inventoryItemId", updateHospitalInventoryItemController);
router.post(
  "/:inventoryItemId/movements",
  recordHospitalInventoryMovementController,
);
router.get(
  "/:inventoryItemId/movements",
  getHospitalInventoryMovementsController,
);

export default router;
