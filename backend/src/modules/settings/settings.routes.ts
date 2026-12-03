import { Router } from "express";
import { SettingsController } from "./settings.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/require-role.js";

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

settingsRouter.get("/", asyncHandler(SettingsController.getSettings));
settingsRouter.patch("/", requireRole("admin"), asyncHandler(SettingsController.updateSettings));

