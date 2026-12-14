import { Router, type RequestHandler } from "express";
import type { Env } from "../config/env.js";
import { createAuthController } from "../modules/auth/auth.controller.js";
import type { GoogleOAuthClient } from "../modules/auth/google-oauth.client.js";
import { createRequireAuth } from "../middleware/auth.js";

export type AuthRouterDeps = {
  env: Env;
  registerRateLimit: RequestHandler;
  loginRateLimit: RequestHandler;
  passwordResetRateLimit: RequestHandler;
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
  router.post("/logout-all", requireAuth, controller.logoutAll);
  router.get("/me", requireAuth, controller.me);
  router.patch("/me", requireAuth, controller.updateProfile);
  router.post("/me/change-email", requireAuth, controller.changeEmail);
  router.post("/me/change-password", requireAuth, controller.changePassword);
  router.post(
    "/forgot-password",
    deps.passwordResetRateLimit,
    controller.forgotPassword,
  );
  router.post("/reset-password", deps.passwordResetRateLimit, controller.resetPassword);
  router.post("/verify-email", controller.verifyEmail);
  router.post("/resend-verification", requireAuth, controller.resendVerification);
  router.get("/google", deps.loginRateLimit, controller.googleStart);
  router.get("/google/callback", controller.googleCallback);

  return router;
}