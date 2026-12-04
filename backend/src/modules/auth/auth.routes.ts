import { Router } from "express";
import { AuthController } from "./auth.controller.js";
import { validateBody } from "../../common/validate.middleware.js";
import { asyncHandler } from "../../common/async-handler.js";
import { loginSchema, registerSchema } from "../../validators/auth.validator.js";
import { authRateLimit, registerRateLimit } from "../../middleware/rate-limit.js";
import { TeamsController } from "../teams/teams.controller.js";

export const authRouter = Router();

// Stricter rate limit on auth endpoints (10 req / 15 min per IP)
authRouter.post("/register", registerRateLimit, validateBody(registerSchema), asyncHandler(AuthController.register));
authRouter.post("/login", authRateLimit, validateBody(loginSchema), asyncHandler(AuthController.login));
authRouter.post("/logout", AuthController.logout);
authRouter.get("/me", asyncHandler(AuthController.me));


// Accepting a team invitation is public (the token is the credential) and rate-limited like login.
authRouter.get("/invite/:token", authRateLimit, asyncHandler(TeamsController.describeInvite));
authRouter.post("/accept-invite", authRateLimit, asyncHandler(TeamsController.acceptInvite));
