import { Router } from "express";
import { MapsController } from "./maps.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { agentRunRateLimit } from "../../middleware/rate-limit.js";

export const mapsRouter = Router();

mapsRouter.use(requireAuth);

mapsRouter.get("/status", asyncHandler(MapsController.getStatus));
// Each search is a billed Google call, so it shares the run rate limit.
mapsRouter.post("/places/search", agentRunRateLimit, asyncHandler(MapsController.searchPlaces));
