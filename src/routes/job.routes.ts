import { Router } from "express";
import { sendReminders } from "../controllers/job.controller.js";
import { requireCronSecret } from "../middleware/requireCronSecret.js";

const router = Router();

router.post("/reminders", requireCronSecret, sendReminders);

export default router;
