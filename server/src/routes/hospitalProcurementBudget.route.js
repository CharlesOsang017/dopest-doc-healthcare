import express from "express";
import {
  createHospitalProcurementBudgetController,
  getHospitalProcurementBudgetsController,
  updateHospitalProcurementBudgetController,
} from "../controllers/hospitalProcurementBudget.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createHospitalProcurementBudgetController);
router.get("/", getHospitalProcurementBudgetsController);
router.patch("/:budgetId", updateHospitalProcurementBudgetController);

export default router;
