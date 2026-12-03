import { Router } from "express";
import {
  postExchange,
  postLinkToken,
} from "../controllers/plaid.controller.js";
import { authenticate } from "../middleware/authenticate.js";

const router = Router();

router.post("/link-token", authenticate, postLinkToken);
router.post("/exchange", authenticate, postExchange);

export default router;
