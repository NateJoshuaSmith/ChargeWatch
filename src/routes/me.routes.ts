import { Router } from "express";
import { getMe, patchMe, postTestText } from "../controllers/me.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { reminderLimiter } from "../middleware/rateLimit.js";

const router = Router();

router.get("/", authenticate, getMe);
router.patch("/", authenticate, patchMe);
router.post("/test-text", authenticate, reminderLimiter, postTestText);

export default router;
