import { Router } from "express";
import { TeamsController } from "./teams.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/require-role.js";

export const teamsRouter = Router();

teamsRouter.get("/members", requireAuth, asyncHandler(TeamsController.listMembers));
teamsRouter.post("/invite", requireAuth, requireRole("admin"), asyncHandler(TeamsController.inviteMember));
teamsRouter.post("/members/:id/invite-link", requireAuth, requireRole("admin"), asyncHandler(TeamsController.renewInvite));
teamsRouter.patch("/members/:id", requireAuth, requireRole("admin"), asyncHandler(TeamsController.updateRole));
teamsRouter.delete("/members/:id", requireAuth, requireRole("admin"), asyncHandler(TeamsController.removeMember));
