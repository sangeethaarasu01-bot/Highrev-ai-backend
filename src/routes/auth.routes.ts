import { Router, type RequestHandler } from "express";
import type { Env } from "../config/env.js";
import { createAuthController } from "../modules/auth/auth.controller.js";
import type { GoogleOAuthClient } from "../modules/auth/google-oauth.client.js";
import { createRequireAuth } from "../middleware/auth.js";

export type AuthRouterDeps = {
  env: Env;
  registerRateLimit: RequestHandler;
  loginRateLimit: RequestHandler;
  googleOAuthClient?: GoogleOAuthClient;
};

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  const controller = createAuthController({
    env: deps.env,
    googleOAuthClient: deps.googleOAuthClient,
  });
  const requireAuth = createRequireAuth(deps.env);

  router.post("/register", deps.registerRateLimit, controller.register);
  router.post("/login", deps.loginRateLimit, controller.login);
  router.post("/logout", controller.logout);
  router.get("/me", requireAuth, controller.me);
  router.get("/google", deps.loginRateLimit, controller.googleStart);
  router.get("/google/callback", controller.googleCallback);

  return router;
}