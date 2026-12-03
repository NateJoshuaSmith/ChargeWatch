import express from "express";
import healthRoutes from "./routes/health.routes.js";
import exchangeRateRoutes from "./routes/exchangeRate.routes.js";
import authRoutes from "./routes/auth.routes.js";
import meRoutes from "./routes/me.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import householdRoutes from "./routes/household.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import jobRoutes from "./routes/job.routes.js";
import plaidRoutes from "./routes/plaid.routes.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();

// Don't advertise the framework in every response.
app.disable("x-powered-by");

// Render puts one proxy in front of the app. Trust exactly that hop so req.ip is
// the real client IP, which the rate limiter needs.
app.set("trust proxy", 1);

app.use(express.json());
app.use(express.static("public"));
app.use("/health", healthRoutes);
app.use("/api/exchange-rates", exchangeRateRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/me", meRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/households", householdRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/plaid", plaidRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
