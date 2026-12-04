import { Router } from "express";
import { AppModule } from "../../common/module.interface.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { resolveOrgId } from "../../common/resolve-org.js";
import { SearchService } from "./search.service.js";

const searchRouter = Router();
searchRouter.use(requireAuth);
searchRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = await resolveOrgId(req);
    res.json({ results: await SearchService.search(orgId, req.query.q) });
  })
);

export const searchModule: AppModule = { name: "search", routePrefix: "/search", router: searchRouter };
