import express from "express";
import { testSms } from "../controllers/sms.controller.js";
import { protect, authorizeRoles } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/test", protect, authorizeRoles("admin"), testSms);

export default router;
