import type { NextFunction, Request, Response } from "express";
import type { Env } from "../../config/env.js";
import { sendSuccess } from "../../utils/api-response.js";
import { sanitizeInternalRedirectPath } from "../../utils/safe-redirect-path.js";
import {
  changeEmailSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  googleAuthCallbackQuerySchema,
  googleAuthStartQuerySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
  resendVerificationSchema,
  verifyEmailSchema,
} from "./auth.validation.js";
import {
  getCurrentUserProfile,
  loginUser,
  logoutUser,
  registerUserWithVerification,
} from "./auth.service.js";
import {
  changePassword,
  logoutAllDevices,
  passwordResetAckMessage,
  requestEmailChange,
  requestPasswordReset,
  resendEmailVerification,
  resetPasswordWithToken,
  updateUserProfile,
  verifyEmailWithToken,
} from "./account.service.js";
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

  function readSessionToken(req: Request): string | undefined {
    return req.cookies?.[env.SESSION_COOKIE_NAME] as string | undefined;
  }

  return {
    register: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = registerSchema.parse(req.body);
        const { next, ...registerInput } = payload;
        const result = await registerUserWithVerification(registerInput, env, {
          nextPath: sanitizeInternalRedirectPath(next),
        });
        sendSuccess(
          res,
          {
            user: result.user,
            verificationToken: result.verificationToken,
          },
          {
            message: "Registration completed successfully",
            status: 201,
          },
        );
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
        await logoutUser(readSessionToken(req), res, env);
        sendSuccess(res, {}, { message: "Logout successful" });
      } catch (error) {
        next(error);
      }
    },

    logoutAll: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        await logoutAllDevices(req.authUserId, readSessionToken(req));
        sendSuccess(res, {}, {
          message: "Signed out of other devices",
        });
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

    updateProfile: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const payload = updateProfileSchema.parse(req.body);
        const user = await updateUserProfile(req.authUserId, payload);
        sendSuccess(res, { user }, { message: "Profile updated successfully" });
      } catch (error) {
        next(error);
      }
    },

    changeEmail: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const payload = changeEmailSchema.parse(req.body);
        const result = await requestEmailChange(req.authUserId, payload.email);
        sendSuccess(res, result, {
          message:
            "We sent a verification link to your new email address",
        });
      } catch (error) {
        next(error);
      }
    },

    changePassword: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const payload = changePasswordSchema.parse(req.body);
        await changePassword(
          req.authUserId,
          payload.currentPassword,
          payload.newPassword,
          res,
          env,
          readSessionToken(req),
        );
        sendSuccess(res, {}, { message: "Password updated successfully" });
      } catch (error) {
        next(error);
      }
    },

    forgotPassword: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = forgotPasswordSchema.parse(req.body);
        await requestPasswordReset(payload.email);
        sendSuccess(res, {}, {
          message: passwordResetAckMessage(),
        });
      } catch (error) {
        next(error);
      }
    },

    resetPassword: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = resetPasswordSchema.parse(req.body);
        await resetPasswordWithToken(payload.token, payload.password);
        sendSuccess(res, {}, { message: "Password reset successfully" });
      } catch (error) {
        next(error);
      }
    },

    verifyEmail: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const payload = verifyEmailSchema.parse(req.body);
        const user = await verifyEmailWithToken(payload.token);
        sendSuccess(res, { user }, { message: "Email verified successfully" });
      } catch (error) {
        next(error);
      }
    },

    resendVerification: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        if (!req.authUserId) {
          throw new Error("Missing auth user");
        }
        const payload = resendVerificationSchema.parse(req.body ?? {});
        const result = await resendEmailVerification(req.authUserId, {
          nextPath: payload.next,
        });
        sendSuccess(res, result, {
          message: "Verification email sent",
        });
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