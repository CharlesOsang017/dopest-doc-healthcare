import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { createLaboratoryOrder } from "../controllers/laboratoryOrder.model.js";

const router = express.Router();

router.post("/", protect, createLaboratoryOrder);

export default router;
