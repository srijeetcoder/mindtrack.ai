import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

/**
 * CP25 user profiles.
 *
 * Privacy rules (enforced here, never trusted to the client):
 * - A profile is only visible to its owner and to people who share a batch
 *   relationship with them: a teacher sees students enrolled in their own
 *   batches; a student sees their batch teacher(s) and batchmates.
 * - Anyone else gets the same 404 as a nonexistent user, so profile
 *   endpoints cannot be used to probe whether an account exists.
 * - Email is never included in any profile response, including your own.
 * - visibility=PRIVATE reduces the profile other people see to a stub
 *   (name + role only, which batch lists already show); bio, school,
 *   class, interests, display name and avatar colour are withheld.
 * - PATCH only ever edits the caller's own profile; there is no
 *   PATCH /:userId. The judge-demo sandbox middleware also blocks PATCH
 *   for the seeded judge account, so it cannot be polluted.
 */

const router = Router();
router.use(requireAuth);

export const AVATAR_COLORS = [
  "sage", "gold", "clay", "sky", "plum", "teal", "rose", "slate",
] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

const nullableText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v ? v : null)).nullable().optional();

const patchProfileSchema = z.object({
  displayName: nullableText(60),
  bio: nullableText(280),
  school: nullableText(120),
  classLevel: nullableText(60),
  interests: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  avatarColor: z.enum(AVATAR_COLORS).nullable().optional(),
  visibility: z.enum(["BATCH", "PRIVATE"]).optional(),
}).strict();

export interface ProfileFields {
  displayName: string | null;
  bio: string | null;
  school: string | null;
  classLevel: string | null;
  interests: string[];
  avatarColor: string | null;
  visibility: "BATCH" | "PRIVATE";
  profileCompletedAt: Date | null;
}

/** Complete = the three identity fields the prompt asks for are filled. */
export function isProfileComplete(
  p: Pick<ProfileFields, "displayName" | "school" | "classLevel">,
): boolean {
  return Boolean(p.displayName?.trim() && p.school?.trim() && p.classLevel?.trim());
}

function parseInterests(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

const profileSelect = {
  displayName: true, bio: true, school: true, classLevel: true,
  interests: true, avatarColor: true, visibility: true,
  profileCompletedAt: true,
} as const;

type ProfileRow = {
  displayName: string | null; bio: string | null; school: string | null;
  classLevel: string | null; interests: string; avatarColor: string | null;
  visibility: "BATCH" | "PRIVATE"; profileCompletedAt: Date | null;
} | null;

function serialize(
  user: { id: string; name: string; role: string },
  profile: ProfileRow,
  isSelf: boolean,
) {
  const visibility = profile?.visibility ?? "BATCH";
  if (!isSelf && visibility === "PRIVATE") {
    return {
      userId: user.id, name: user.name, role: user.role,
      displayName: null, bio: null, school: null, classLevel: null,
      interests: [] as string[], avatarColor: null,
      visibility, isPrivate: true, isComplete: false,
      profileCompletedAt: null,
    };
  }
  const fields = {
    displayName: profile?.displayName ?? null,
    school: profile?.school ?? null,
    classLevel: profile?.classLevel ?? null,
  };
  return {
    userId: user.id, name: user.name, role: user.role,
    ...fields,
    bio: profile?.bio ?? null,
    interests: parseInterests(profile?.interests),
    avatarColor: profile?.avatarColor ?? null,
    visibility, isPrivate: false,
    isComplete: isProfileComplete(fields),
    profileCompletedAt: profile?.profileCompletedAt ?? null,
  };
}

async function loadUser(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, isDeleting: true, profile: { select: profileSelect } },
  });
}

router.get("/me", async (req, res) => {
  const user = await loadUser(req.user!.id);
  if (!user) { res.status(404).json({ error: "Profile not found" }); return; }
  res.json({ profile: serialize(user, user.profile, true) });
});

router.patch("/me", async (req, res) => {
  const parsed = patchProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({
      error: "Invalid profile data",
      ...(parsed.success ? {} : { details: parsed.error.flatten() }),
    });
    return;
  }
  const existing = await prisma.profile.findUnique({
    where: { userId: req.user!.id }, select: profileSelect,
  });
  const merged = {
    displayName: parsed.data.displayName !== undefined ? parsed.data.displayName : existing?.displayName ?? null,
    bio: parsed.data.bio !== undefined ? parsed.data.bio : existing?.bio ?? null,
    school: parsed.data.school !== undefined ? parsed.data.school : existing?.school ?? null,
    classLevel: parsed.data.classLevel !== undefined ? parsed.data.classLevel : existing?.classLevel ?? null,
    avatarColor: parsed.data.avatarColor !== undefined ? parsed.data.avatarColor : existing?.avatarColor ?? null,
    visibility: parsed.data.visibility ?? existing?.visibility ?? "BATCH",
  };
  // Dedupe interests case-insensitively, preserving the first spelling.
  const interests = parsed.data.interests !== undefined
    ? parsed.data.interests.filter(
        (interest, index, all) =>
          all.findIndex((other) => other.toLowerCase() === interest.toLowerCase()) === index,
      )
    : parseInterests(existing?.interests);
  const complete = isProfileComplete(merged);
  // Keep the original completion moment while the profile stays complete;
  // clearing a required field makes it incomplete again (banner returns).
  const profileCompletedAt = complete
    ? existing?.profileCompletedAt ?? new Date()
    : null;
  const data = { ...merged, interests: JSON.stringify(interests), profileCompletedAt };
  const profile = await prisma.profile.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id, ...data },
    update: data,
    select: profileSelect,
  });
  res.json({
    profile: serialize(
      { id: req.user!.id, name: req.user!.name, role: req.user!.role },
      profile, true,
    ),
  });
});

/** Same-batch relationship between viewer and target (see header rules). */
async function canViewProfile(
  viewer: { id: string; role: string },
  targetId: string,
): Promise<boolean> {
  if (viewer.id === targetId) return true;
  if (viewer.role === "TEACHER") {
    // Teacher -> student enrolled in one of the teacher's batches.
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: targetId, batch: { teacherId: viewer.id } },
      select: { id: true },
    });
    return Boolean(enrollment);
  }
  const [asTeacher, asBatchmate] = await Promise.all([
    // Student -> teacher of a batch the student is enrolled in.
    prisma.batch.findFirst({
      where: { teacherId: targetId, enrollments: { some: { studentId: viewer.id } } },
      select: { id: true },
    }),
    // Student -> fellow student sharing at least one batch.
    prisma.enrollment.findFirst({
      where: {
        studentId: targetId,
        batch: { enrollments: { some: { studentId: viewer.id } } },
      },
      select: { id: true },
    }),
  ]);
  return Boolean(asTeacher || asBatchmate);
}

router.get("/:userId", async (req, res) => {
  const targetId = String(req.params.userId);
  const [user, allowed] = await Promise.all([
    loadUser(targetId),
    canViewProfile(req.user!, targetId),
  ]);
  // Identical 404 for missing, deleting, and not-same-batch users.
  if (!user || user.isDeleting || !allowed) {
    res.status(404).json({ error: "Profile not found" });
    return;
  }
  res.json({ profile: serialize(user, user.profile, user.id === req.user!.id) });
});

export default router;
