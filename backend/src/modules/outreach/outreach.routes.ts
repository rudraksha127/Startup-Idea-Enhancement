import { Router } from "express";
import { OutreachController } from "./outreach.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/require-role.js";

export const outreachRouter = Router();

outreachRouter.use(requireAuth);

outreachRouter.get("/messages", asyncHandler(OutreachController.listMessages));
outreachRouter.post("/messages", asyncHandler(OutreachController.createDraft));
outreachRouter.get("/messages/:id", asyncHandler(OutreachController.getMessage));
outreachRouter.patch("/messages/:id", asyncHandler(OutreachController.editMessage));
outreachRouter.delete("/messages/:id", asyncHandler(OutreachController.deleteMessage));
outreachRouter.post("/messages/:id/submit", asyncHandler(OutreachController.submit));
outreachRouter.post("/messages/:id/approve", requireRole("admin"), asyncHandler(OutreachController.approve));
outreachRouter.post("/bulk-approve", requireRole("admin"), asyncHandler(OutreachController.bulkApprove));
outreachRouter.post("/messages/:id/reject", requireRole("admin"), asyncHandler(OutreachController.reject));
outreachRouter.post("/messages/:id/draft", asyncHandler(OutreachController.backToDraft));
outreachRouter.post("/messages/:id/mark-sent", asyncHandler(OutreachController.markSent));
outreachRouter.post("/messages/:id/send", asyncHandler(OutreachController.send));
outreachRouter.post("/messages/:id/reply", asyncHandler(OutreachController.logReply));
outreachRouter.get("/replies", asyncHandler(OutreachController.listReplies));
outreachRouter.get("/suppressions", asyncHandler(OutreachController.listSuppressions));
outreachRouter.post("/suppressions", asyncHandler(OutreachController.addSuppression));
outreachRouter.delete("/suppressions/:id", requireRole("admin"), asyncHandler(OutreachController.removeSuppression));
