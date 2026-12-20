import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";

export interface AuthTokenPayload {
  userId: string;
  role: Role;
  /** Token version; bumped on password reset to revoke old sessions. */
  tv?: number;
}

const BCRYPT_ROUNDS = 10;

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be configured in production");
  }
  return "mindtrack-dev-only-secret-change-me";
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

/**
 * Signs a stateless JWT containing ONLY userId, role, and token version.
 * Never embeds geniffySpace; student spaces are derived server-side from userId.
 */
export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(
    { userId: payload.userId, role: payload.role, tv: payload.tv ?? 0 },
    getJwtSecret(),
    { expiresIn: "7d" }
  );
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
  if (!decoded || typeof decoded.userId !== "string" || typeof decoded.role !== "string") {
    throw new Error("Invalid token payload");
  }
  return {
    userId: decoded.userId,
    role: decoded.role as Role,
    // Tokens issued before token versioning have no tv claim; treat as 0.
    tv: typeof decoded.tv === "number" ? decoded.tv : 0,
  };
}
