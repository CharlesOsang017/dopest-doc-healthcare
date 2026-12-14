import express from "express";

import {
  createHomeCareService,
  getActiveHomeCareServices,
  getMyHomeCareServices,
} from "../controllers/homeCareService.controller.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/", createHomeCareService);
router.get("/", getActiveHomeCareServices);
router.get("/my", getMyHomeCareServices);

export default router;
