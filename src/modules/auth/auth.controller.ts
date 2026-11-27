import type { NextFunction, Request, Response } from "express";
import type { Env } from "../../config/env.js";
import { sendSuccess } from "../../utils/api-response.js";
import {
  googleAuthCallbackQuerySchema,
  googleAuthStartQuerySchema,
  loginSchema,
  registerSchema,
} from "./auth.validation.js";
import {
  getCurrentUserProfile,
  loginUser,
  logoutUser,
  registerUser,
} from "./auth.service.js";
import { createGoogleOAuthClient } from "./google-oauth.client.js";
import {
  createGoogleAuthService,
  sanitizeOAuthReturnTo,
} from "./google-auth.service.js";
import type { GoogleOAuthClient } from "./google-oauth.client.js";

export type AuthControllerDeps = {
  env: Env;
  googleOAuthClient?: GoogleOAuthClient;
};

export function createAuthController(deps: AuthControllerDeps) {
  const { env } = deps;
  const googleAuth = createGoogleAuthService({
    env,
    oauthClient: deps.googleOAuthClient ?? createGoogleOAuthClient(env),
  });

  return {
    register: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = registerSchema.parse(req.body);
        const user = await registerUser(payload);
        sendSuccess(res, { user }, {
          message: "Registration completed successfully",
          status: 201,
        });
      } catch (error) {
        next(error);
      }
    },

    login: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = loginSchema.parse(req.body);
        const user = await loginUser(payload, res, env);
        sendSuccess(res, { user }, {
          message: "Login successful",
        });
      } catch (error) {
        next(error);
      }
    },

    logout: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const token = req.cookies?.[env.SESSION_COOKIE_NAME] as
          | string
          | undefined;
        await logoutUser(token, res, env);
        sendSuccess(res, {}, { message: "Logout successful" });
      } catch (error) {
        next(error);
      }
    },

    me: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const profile = await getCurrentUserProfile(req.authUserId);
        sendSuccess(res, profile, { message: "Profile retrieved successfully" });
      } catch (error) {
        next(error);
      }
    },

    googleStart: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = googleAuthStartQuerySchema.parse(req.query);
        const { authorizationUrl } = await googleAuth.beginSignIn(
          sanitizeOAuthReturnTo(query.returnTo),
        );
        res.redirect(302, authorizationUrl);
      } catch (error) {
        next(error);
      }
    },

    googleCallback: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = googleAuthCallbackQuerySchema.parse(req.query);
        const { redirectUrl } = await googleAuth.completeCallback({
          code: query.code,
          state: query.state,
          error: query.error,
          errorDescription: query.error_description,
          res,
        });
        res.redirect(302, redirectUrl);
      } catch (error) {
        next(error);
      }
    },
  };
}