import { Router } from "express";
import { DiscoveryController } from "./discovery.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/require-role.js";
import { agentRunRateLimit } from "../../middleware/rate-limit.js";

export const discoveryRouter = Router();

discoveryRouter.use(requireAuth);

discoveryRouter.get("/searches", asyncHandler(DiscoveryController.listSearches));
discoveryRouter.post("/searches", requireRole("admin"), asyncHandler(DiscoveryController.addSearch));
discoveryRouter.patch("/searches/:id", requireRole("admin"), asyncHandler(DiscoveryController.updateSearch));
discoveryRouter.delete("/searches/:id", requireRole("admin"), asyncHandler(DiscoveryController.deleteSearch));
discoveryRouter.put("/settings", requireRole("admin"), asyncHandler(DiscoveryController.updateSettings));
discoveryRouter.get("/runs", asyncHandler(DiscoveryController.listRuns));
// Each run makes billed Google calls, so it shares the run rate limit.
discoveryRouter.post("/run", requireRole("admin"), agentRunRateLimit, asyncHandler(DiscoveryController.runNow));
discoveryRouter.post("/explore", agentRunRateLimit, asyncHandler(DiscoveryController.explore));
discoveryRouter.post("/enrich-preview", agentRunRateLimit, asyncHandler(DiscoveryController.enrichPreview));
discoveryRouter.post("/autonomous-campaign", requireRole("admin"), agentRunRateLimit, asyncHandler(DiscoveryController.runAutonomousCampaign));
discoveryRouter.get("/daily-target", asyncHandler(DiscoveryController.dailyTarget));
discoveryRouter.post("/save-bulk", asyncHandler(DiscoveryController.saveBulk));
discoveryRouter.get("/directory", asyncHandler(DiscoveryController.directory));
