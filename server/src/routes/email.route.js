import express from "express";
import {
  testEmailConnection,
  testEmail,
} from "../controllers/email.controller.js";
import { protect, authorizeRoles } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, authorizeRoles("admin"));

router.get("/test-connection", testEmailConnection);
router.post("/test", testEmail);

export default router;
