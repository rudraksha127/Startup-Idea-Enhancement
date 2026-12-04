import { Router } from "express";
import { AppModule } from "../../common/module.interface.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { resolveOrgId } from "../../common/resolve-org.js";
import { NotificationsService } from "./notifications.service.js";

const notificationsRouter = Router();
notificationsRouter.use(requireAuth);
notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = await resolveOrgId(req);
    const notifications = await NotificationsService.list(orgId);
    res.json({ notifications, unreadCount: notifications.length });
  })
);

export const notificationsModule: AppModule = { name: "notifications", routePrefix: "/notifications", router: notificationsRouter };
