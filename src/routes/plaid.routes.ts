import { Router } from "express";
import {
  getBank,
  postExchange,
  postLinkToken,
  postSync,
} from "../controllers/plaid.controller.js";
import { authenticate } from "../middleware/authenticate.js";

const router = Router();

router.post("/link-token", authenticate, postLinkToken);
router.post("/exchange", authenticate, postExchange);
router.get("/bank", authenticate, getBank);
router.post("/sync", authenticate, postSync);

export default router;
