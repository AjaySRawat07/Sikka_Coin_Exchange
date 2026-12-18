import type { CookieOptions, Response } from "express";

export const REFRESH_TOKEN_COOKIE_NAME = "refresh_token";
const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function resolveSameSite(): "strict" | "lax" | "none" {
  const raw = (process.env.COOKIE_SAME_SITE ?? "strict").trim().toLowerCase();
  if (raw === "lax" || raw === "none" || raw === "strict") {
    return raw;
  }
  return "strict";
}

function getBaseCookieOptions(): CookieOptions {
  const sameSite = resolveSameSite();
  const explicitSecure = process.env.COOKIE_SECURE?.trim().toLowerCase();
  const secure =
    sameSite === "none"
      ? true
      : explicitSecure === "true"
        ? true
        : explicitSecure === "false"
          ? false
          : process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/api/auth",
  };
}

export function setRefreshTokenCookie(res: Response, token: string): void {
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, token, {
    ...getBaseCookieOptions(),
    maxAge: REFRESH_TOKEN_MAX_AGE_MS,
  });
}

export function clearRefreshTokenCookie(res: Response): void {
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, getBaseCookieOptions());
}
