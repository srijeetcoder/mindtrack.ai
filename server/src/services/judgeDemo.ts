/**
 * One-click Judge Demo account.
 *
 * The seeded demo student judges can enter without registration/OTP.
 * Configured server-side only: JUDGE_DEMO_EMAIL overrides the default,
 * and setting it to an empty string disables the demo login entirely.
 * No credentials are ever sent to or stored in the client.
 */
const DEFAULT_JUDGE_DEMO_EMAIL = "himanshusharma2@gmail.com";

export function getJudgeDemoEmail(): string | null {
  const configured = process.env.JUDGE_DEMO_EMAIL;
  if (configured !== undefined) {
    const trimmed = configured.trim().toLowerCase();
    return trimmed ? trimmed : null;
  }
  return DEFAULT_JUDGE_DEMO_EMAIL;
}

export function isJudgeDemoEmail(email: string | null | undefined): boolean {
  const demoEmail = getJudgeDemoEmail();
  return Boolean(demoEmail && email && email.trim().toLowerCase() === demoEmail);
}
