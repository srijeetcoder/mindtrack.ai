import type { NextFunction, Request, Response } from "express";
import type { Role } from "@prisma/client";
import { prisma } from "../db.js";
import { verifyAuthToken } from "../lib/auth.js";
import { getAuthState } from "../services/authSecurity.js";

/**
 * Verifies the Bearer JWT, loads the user from SQLite, and blocks access if
 * the user is missing or currently undergoing "Forget me" deletion.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        preferredLang: true,
        isDeleting: true,
      },
    });

    if (!user) {
      res.status(401).json({ error: "User account no longer exists" });
      return;
    }

    if (user.isDeleting) {
      res.status(403).json({
        error: "Account erasure in progress; access is disabled",
      });
      return;
    }

    // Session revocation: a token whose version no longer matches the
    // stored AuthState (e.g. after a password reset) is rejected. Missing
    // row/table (pre-migration deploy, grandfathered user) allows access.
    const { available, state } = await getAuthState(user.id);
    if (available && state && (payload.tv ?? 0) !== state.tokenVersion) {
      res.status(401).json({
        error: "Session expired. Please sign in again.",
        code: "TOKEN_REVOKED",
      });
      return;
    }

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      preferredLang: user.preferredLang,
    };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired authentication token" });
  }
}

/**
 * Role-based access control guard. Must be used after requireAuth.
 */
export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}
