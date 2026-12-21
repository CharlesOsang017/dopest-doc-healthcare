import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createSupplierProfile,
  getMySupplierProfile,
  updateSupplierProfile,
  getPendingSuppliers,
  updateSupplierVerification,
} from "../controllers/supplierProfile.controller.js";

const router = express.Router();

router.use(protect);

// Supplier profile management
router.post("/", createSupplierProfile);
router.get("/me", getMySupplierProfile);
router.patch("/me", updateSupplierProfile);

// Admin supplier verification
router.get("/admin/pending", getPendingSuppliers);
router.patch("/admin/:supplierId/verification", updateSupplierVerification);

export default router;
