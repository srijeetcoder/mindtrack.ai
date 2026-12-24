import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GraduationCap, Loader2, Lock, School, Sparkles, X } from "lucide-react";
import { api, type AvatarColor, type UserProfile } from "../lib/api";

/**
 * CP25 profiles: avatar chip, view/edit modal, and the incomplete-profile
 * banner. The server enforces who may see what (same-batch only, PRIVATE
 * stub, no email); this component only renders what the API returns.
 */

export const AVATAR_COLORS: AvatarColor[] = [
  "sage", "gold", "clay", "sky", "plum", "teal", "rose", "slate",
];

const AVATAR_BG: Record<AvatarColor, string> = {
  sage: "#3c4f3a", gold: "#b98a2f", clay: "#b0563a", sky: "#4a7396",
  plum: "#7a4a6e", teal: "#2f7a72", rose: "#b04a5e", slate: "#5a6472",
};

export function ProfileAvatar({
  name, displayName, avatarColor, size = "md",
}: {
  name: string;
  displayName?: string | null;
  avatarColor?: AvatarColor | string | null;
  size?: "sm" | "md" | "lg";
}) {
  const label = (displayName || name).trim();
  const initials = label.split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase() || "?";
  const bg = AVATAR_BG[(avatarColor as AvatarColor) ?? "sage"] ?? AVATAR_BG.sage;
  const dims = size === "lg" ? "h-16 w-16 text-xl" : size === "sm" ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm";
  return (
    <span
      aria-hidden="true"
      className={`grid ${dims} shrink-0 place-items-center rounded-full font-bold text-white`}
      style={{ backgroundColor: bg }}
    >
      {initials}
    </span>
  );
}

export function ProfileBanner({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="mb-5 flex flex-col gap-3 rounded-[20px] border border-[#E5C878] bg-[#FFF8E1] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2.5 text-sm leading-relaxed text-[#6B5510]">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.9} />
        <span>
          <strong className="font-semibold">{t("profile.bannerTitle")}</strong>{" "}
          {t("profile.bannerCopy")}
        </span>
      </p>
      <button
        type="button" onClick={onOpen}
        className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm"
      >
        {t("profile.completeNow")}
      </button>
    </div>
  );
}

const input = "input-field min-h-11 w-full px-3.5 py-2.5 text-sm";
const labelCls = "block text-[13px] font-semibold text-[#2a2d24]";

export function ProfileModal({
  userId, isSelf, prompt = false, onClose, onSaved,
}: {
  userId: string;
  isSelf: boolean;
  /** True right after registration: heading asks to complete the profile. */
  prompt?: boolean;
  onClose: () => void;
  onSaved?: (profile: UserProfile) => void;
}) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [incompleteHint, setIncompleteHint] = useState(false);
  const [form, setForm] = useState({
    displayName: "", bio: "", school: "", classLevel: "",
    interests: "", avatarColor: "sage" as AvatarColor,
    visibility: "BATCH" as "BATCH" | "PRIVATE",
  });

  useEffect(() => {
    let alive = true;
    (isSelf ? api.myProfile() : api.userProfile(userId))
      .then(({ profile: loaded }) => {
        if (!alive) return;
        setProfile(loaded);
        setForm({
          displayName: loaded.displayName ?? "",
          bio: loaded.bio ?? "",
          school: loaded.school ?? "",
          classLevel: loaded.classLevel ?? "",
          interests: loaded.interests.join(", "),
          avatarColor: (loaded.avatarColor as AvatarColor) ?? "sage",
          visibility: loaded.visibility,
        });
      })
      .catch(() => { if (alive) setError(t("profile.notAvailable")); });
    return () => { alive = false; };
  }, [userId, isSelf, t]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    setIncompleteHint(false);
    try {
      const { profile: saved } = await api.updateMyProfile({
        displayName: form.displayName.trim() || null,
        bio: form.bio.trim() || null,
        school: form.school.trim() || null,
        classLevel: form.classLevel.trim() || null,
        interests: form.interests.split(",").map((i) => i.trim()).filter(Boolean).slice(0, 10),
        avatarColor: form.avatarColor,
        visibility: form.visibility,
      });
      setProfile(saved);
      onSaved?.(saved);
      if (saved.isComplete) onClose();
      else setIncompleteHint(true);
    } catch {
      setSaveError(t("profile.saveError"));
    } finally {
      setSaving(false);
    }
  }

  const heading = isSelf
    ? (prompt && !profile?.isComplete ? t("profile.promptTitle") : t("profile.myProfile"))
    : t("profile.title");

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-[#2a2d24]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[24px] border border-[#e3dfd2] bg-[#FFFDF6] p-5 shadow-2xl sm:rounded-[24px] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="profile-dialog-title" className="text-lg font-semibold text-[#2a2d24]">{heading}</h2>
          <button
            type="button" onClick={onClose} aria-label={t("profile.close")}
            className="btn-secondary grid h-11 w-11 shrink-0 place-items-center rounded-xl"
          >
            <X className="h-5 w-5" strokeWidth={1.8} />
          </button>
        </div>

        {!profile && !error && (
          <p className="mt-6 flex items-center gap-2 text-sm text-[#65685c]">
            <Loader2 className="h-4 w-4 animate-spin" />{t("profile.loading")}
          </p>
        )}
        {error && <p role="alert" className="alert-error mt-4 px-4 py-3 text-sm">{error}</p>}

        {profile && !isSelf && (
          <div className="mt-4">
            <div className="flex items-center gap-3.5">
              <ProfileAvatar name={profile.name} displayName={profile.displayName} avatarColor={profile.avatarColor} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold text-[#2a2d24]">
                  {profile.displayName || profile.name}
                </p>
                <p className="text-sm text-[#65685c]">
                  {profile.role === "TEACHER" ? t("profile.roleTeacher") : t("profile.roleStudent")}
                  {profile.displayName && profile.displayName !== profile.name ? ` · ${profile.name}` : ""}
                </p>
              </div>
            </div>
            {profile.isPrivate ? (
              <p className="mt-5 flex items-start gap-2 rounded-2xl border border-[#e3dfd2] bg-white px-4 py-3.5 text-sm leading-relaxed text-[#65685c]">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#3c4f3a]" strokeWidth={1.8} />
                {t("profile.privateCopy")}
              </p>
            ) : (
              <div className="mt-5 space-y-3 text-sm leading-relaxed text-[#4c5044]">
                {profile.bio && <p className="whitespace-pre-wrap break-words">{profile.bio}</p>}
                {profile.school && (
                  <p className="flex items-center gap-2">
                    <School className="h-4 w-4 shrink-0 text-[#3c4f3a]" strokeWidth={1.8} />
                    <span><strong className="font-semibold">{t("profile.school")}:</strong> {profile.school}</span>
                  </p>
                )}
                {profile.classLevel && (
                  <p className="flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 shrink-0 text-[#3c4f3a]" strokeWidth={1.8} />
                    <span><strong className="font-semibold">{t("profile.classLevel")}:</strong> {profile.classLevel}</span>
                  </p>
                )}
                {profile.interests.length > 0 && (
                  <div>
                    <p className="font-semibold">{t("profile.interests")}</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {profile.interests.map((interest) => (
                        <li key={interest} className="rounded-full bg-[#eef0e4] px-2.5 py-1 text-xs font-semibold text-[#3c4f3a]">
                          {interest}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {!profile.bio && !profile.school && !profile.classLevel && profile.interests.length === 0 && (
                  <p className="text-[#65685c]">{t("profile.emptyCopy")}</p>
                )}
              </div>
            )}
          </div>
        )}

        {profile && isSelf && (
          <form onSubmit={save} className="mt-4 space-y-4">
            <div className="flex items-center gap-3.5">
              <ProfileAvatar name={profile.name} displayName={form.displayName} avatarColor={form.avatarColor} size="lg" />
              <div>
                <p className="font-semibold text-[#2a2d24]">{form.displayName.trim() || profile.name}</p>
                <p className="text-sm text-[#65685c]">
                  {profile.role === "TEACHER" ? t("profile.roleTeacher") : t("profile.roleStudent")}
                  {" · "}{profile.isComplete ? t("profile.complete") : t("profile.incomplete")}
                </p>
              </div>
            </div>
            {prompt && !profile.isComplete && (
              <p className="text-sm leading-relaxed text-[#65685c]">{t("profile.promptCopy")}</p>
            )}

            <div>
              <label htmlFor="profile-display-name" className={labelCls}>{t("profile.displayName")} *</label>
              <input id="profile-display-name" data-allow-paste value={form.displayName} maxLength={60}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder={t("profile.displayNamePlaceholder")} className={`${input} mt-1.5`} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="profile-school" className={labelCls}>{t("profile.school")} *</label>
                <input id="profile-school" data-allow-paste value={form.school} maxLength={120}
                  onChange={(e) => setForm({ ...form, school: e.target.value })}
                  placeholder={t("profile.schoolPlaceholder")} className={`${input} mt-1.5`} />
              </div>
              <div>
                <label htmlFor="profile-class" className={labelCls}>{t("profile.classLevel")} *</label>
                <input id="profile-class" data-allow-paste value={form.classLevel} maxLength={60}
                  onChange={(e) => setForm({ ...form, classLevel: e.target.value })}
                  placeholder={t("profile.classLevelPlaceholder")} className={`${input} mt-1.5`} />
              </div>
            </div>
            <div>
              <label htmlFor="profile-bio" className={labelCls}>{t("profile.bio")}</label>
              <textarea id="profile-bio" data-allow-paste value={form.bio} maxLength={280} rows={3}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                placeholder={t("profile.bioPlaceholder")} className={`${input} mt-1.5 resize-y`} />
            </div>
            <div>
              <label htmlFor="profile-interests" className={labelCls}>{t("profile.interests")}</label>
              <input id="profile-interests" data-allow-paste value={form.interests}
                onChange={(e) => setForm({ ...form, interests: e.target.value })}
                placeholder={t("profile.interestsPlaceholder")} className={`${input} mt-1.5`} />
              <p className="mt-1 text-xs text-[#65685c]">{t("profile.interestsHint")}</p>
            </div>

            <fieldset>
              <legend className={labelCls}>{t("profile.avatarColor")}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color} type="button"
                    aria-label={t(`profile.color.${color}`)}
                    aria-pressed={form.avatarColor === color}
                    onClick={() => setForm({ ...form, avatarColor: color })}
                    className={`grid h-11 w-11 place-items-center rounded-full text-white transition ${form.avatarColor === color ? "ring-2 ring-[#2a2d24] ring-offset-2 ring-offset-[#FFFDF6]" : ""}`}
                    style={{ backgroundColor: AVATAR_BG[color] }}
                  >
                    {(form.displayName.trim() || profile.name).charAt(0).toUpperCase()}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className={labelCls}>{t("profile.visibility")}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {([
                  { value: "BATCH", title: t("profile.visibilityBatch"), copy: t("profile.visibilityBatchCopy") },
                  { value: "PRIVATE", title: t("profile.visibilityPrivate"), copy: t("profile.visibilityPrivateCopy") },
                ] as const).map((option) => (
                  <label
                    key={option.value}
                    className={`cursor-pointer rounded-2xl border px-3.5 py-3 ${form.visibility === option.value ? "border-[#3c4f3a] bg-[#eef0e4]" : "border-[#e3dfd2] bg-white"}`}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-[#2a2d24]">
                      <input
                        type="radio" name="profile-visibility" value={option.value}
                        checked={form.visibility === option.value}
                        onChange={() => setForm({ ...form, visibility: option.value })}
                        className="h-4 w-4 accent-[#3c4f3a]"
                      />
                      {option.title}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-[#65685c]">{option.copy}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {incompleteHint && (
              <p role="status" className="rounded-2xl border border-[#E5C878] bg-[#FFF8E1] px-4 py-3 text-sm text-[#6B5510]">
                {t("profile.requiredHint")}
              </p>
            )}
            {saveError && <p role="alert" className="alert-error px-4 py-3 text-sm">{saveError}</p>}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} className="btn-secondary min-h-11 px-4 text-sm">
                {t("profile.later")}
              </button>
              <button
                type="submit" disabled={saving} aria-busy={saving}
                className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-sm disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? t("profile.saving") : t("profile.save")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
