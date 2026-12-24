import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, Eye, EyeOff, Loader2, MailCheck, Sparkles } from "lucide-react";
import { api, ApiError, setStoredToken, type AuthUser, type OtpPurpose } from "../lib/api";
import { asLanguage, prefersReducedMotion } from "../lib/format";
import { BootLoader } from "./BootLoader";
import Logo from "./Logo";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_COOLDOWN_SECONDS = 60;

type AuthMode = "login" | "register" | "verify" | "forgot" | "reset";

function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (password.length < 8) return 1;
  return Math.min(4, Math.max(1, score - 1)) as 1 | 2 | 3 | 4;
}

function OtpInputs({
  value,
  onChange,
  disabled,
  idPrefix,
  shakeSignal = 0,
  success = false,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
  idPrefix: string;
  shakeSignal?: number;
  success?: boolean;
}) {
  const { t } = useTranslation();
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const prevDigits = useRef<string[]>(digits);
  const [boxAnim, setBoxAnim] = useState<Array<"pop" | "shrink" | null>>(Array(6).fill(null));
  const [shaking, setShaking] = useState(false);

  // Pop + ring when a digit lands (staggered on paste), shrink/settle on removal.
  useEffect(() => {
    const prev = prevDigits.current;
    if (prev.join("") === digits.join("")) return;
    const next = digits.map((d, i) => (d && d !== prev[i] ? "pop" : !d && prev[i] ? "shrink" : null)) as Array<"pop" | "shrink" | null>;
    prevDigits.current = digits;
    if (next.some(Boolean)) setBoxAnim(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!shakeSignal) return;
    setShaking(true);
    refs.current[0]?.focus();
    refs.current[0]?.select();
  }, [shakeSignal]);

  function focus(index: number) {
    const el = refs.current[Math.max(0, Math.min(5, index))];
    el?.focus();
    el?.select();
  }

  function setDigit(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      onChange(digits.map((d, i) => (i === index ? "" : d)).join(""));
      return;
    }
    // Typing or autofill may deliver several digits at once: spread them.
    const next = [...digits];
    cleaned.slice(0, 6 - index).split("").forEach((d, offset) => { next[index + offset] = d; });
    onChange(next.join(""));
    focus(Math.min(5, index + cleaned.length));
  }

  function handlePaste(index: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!text) return;
    e.preventDefault();
    const next = [...digits];
    text.split("").forEach((d, offset) => { if (index + offset < 6) next[index + offset] = d; });
    onChange(next.join(""));
    focus(Math.min(5, index + text.length));
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      e.preventDefault();
      onChange(digits.map((d, i) => (i === index - 1 ? "" : d)).join(""));
      focus(index - 1);
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault(); focus(index - 1);
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault(); focus(index + 1);
    }
  }

  return (
    <div>
      <span id={`${idPrefix}-label`} className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
        {t("auth.codeLabel")}
      </span>
      <div
        className={`relative grid grid-cols-6 gap-2 sm:gap-2.5${shaking ? " otp-shake" : ""}${success ? " otp-success" : ""}`}
        role="group"
        aria-labelledby={`${idPrefix}-label`}
        aria-live={success ? "polite" : undefined}
        onAnimationEnd={(e) => { if (e.target === e.currentTarget) setShaking(false); }}
      >
        {success && (
          <span className="otp-check pointer-events-none absolute inset-0 z-10 flex items-center justify-center" role="status" aria-label={t("auth.verifyBtn")}>
            <span className="otp-check-ring flex h-14 w-14 items-center justify-center rounded-full bg-[#3c4f3a] text-white shadow-[0_12px_28px_rgba(60,79,58,.3)]">
              <Check className="h-7 w-7" strokeWidth={2.6} aria-hidden="true" />
            </span>
          </span>
        )}
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => { refs.current[index] = el; }}
            id={`${idPrefix}-${index}`}
            data-allow-paste
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            aria-label={t("auth.codeDigit", { index: index + 1 })}
            maxLength={index === 0 ? 6 : 1}
            disabled={disabled}
            value={digit}
            onChange={(e) => setDigit(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            onPaste={(e) => handlePaste(index, e)}
            onFocus={(e) => e.target.select()}
            style={{ animationDelay: success ? `${index * 35}ms` : boxAnim[index] ? `${index * 45}ms` : undefined }}
            onAnimationEnd={() => setBoxAnim((cur) => cur.map((a, i) => (i === index ? null : a)))}
            className={`otp-box input-field auth-input min-h-14 w-full px-0 py-3 text-center text-xl font-semibold tabular-nums tracking-normal${digit ? " otp-box-filled" : ""}${boxAnim[index] === "pop" ? " otp-pop" : boxAnim[index] === "shrink" ? " otp-shrink" : ""}`}
          />
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-[#65685c]">{t("auth.codeExpiry")}</p>
    </div>
  );
}

interface AuthViewProps {
  onAuthenticated: (user: AuthUser, justRegistered?: boolean) => void;
  initialMode?: "login" | "register";
  onBack?: () => void;
}

export function AuthView({ onAuthenticated, initialMode = "login", onBack }: AuthViewProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [role, setRole] = useState<"STUDENT" | "TEACHER">("STUDENT");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [otpShake, setOtpShake] = useState(0);
  const [otpSuccess, setOtpSuccess] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [judgeLoading, setJudgeLoading] = useState(false);

  const lang = asLanguage(i18n.language);
  const emailValid = EMAIL_PATTERN.test(email.trim());
  const showEmailError = emailTouched && email.length > 0 && !emailValid;
  const strength = passwordStrength(password);
  const strengthLabel = [t("auth.strengthWeak"), t("auth.strengthWeak"), t("auth.strengthFair"), t("auth.strengthGood"), t("auth.strengthStrong")][strength];
  const strengthColor = ["#e3dfd2", "#D98A7E", "#E3B341", "#7FB069", "#3c4f3a"][strength];
  const showTabs = mode === "login" || mode === "register";
  const showStrength = mode === "register" || mode === "reset";

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown > 0]);

  // Calm exit: card fades/scales down while the branded veil fades in,
  // then the parent swaps views underneath it (dashboard / landing).
  function leaveTo(next: () => void) {
    if (prefersReducedMotion()) { next(); return; }
    setLeaving(true);
    window.setTimeout(next, 340);
  }

  function goTo(next: AuthMode, opts: { notice?: string | null; startCooldown?: boolean } = {}) {
    setMode(next);
    setError(null);
    setNotice(opts.notice ?? null);
    setOtp("");
    setOtpSuccess(false);
    setShowPassword(false);
    setCooldown(opts.startCooldown ? RESEND_COOLDOWN_SECONDS : 0);
  }

  async function resend(purpose: OtpPurpose, targetEmail = email.trim(), force = false, keepNotice = false) {
    if (resending || (!force && cooldown > 0) || !EMAIL_PATTERN.test(targetEmail)) return;
    setResending(true);
    setError(null);
    try {
      await api.resendOtp(targetEmail, purpose);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      if (!keepNotice) setNotice(t("auth.codeResent"));
    } catch {
      // Generic on purpose: never reveal whether the account exists.
      if (!keepNotice) setNotice(t("auth.codeResent"));
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } finally {
      setResending(false);
    }
  }

  async function handleJudgeDemo() {
    if (loading || judgeLoading) return;
    setError(null);
    setJudgeLoading(true);
    try {
      const res = await api.judgeDemo();
      setStoredToken(res.token);
      leaveTo(() => onAuthenticated(res.user));
    } catch {
      setError(t("auth.judgeDemoError"));
      setJudgeLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || judgeLoading) return;
    setEmailTouched(true);
    if (!emailValid) return;
    if ((mode === "verify" || mode === "reset") && otp.length !== 6) {
      setOtpShake((n) => n + 1);
      setError(t("auth.codeIncomplete"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await api.login(email.trim(), password);
        setStoredToken(res.token);
        leaveTo(() => onAuthenticated(res.user));
      } else if (mode === "register") {
        const res = await api.register({
          email: email.trim(),
          name,
          password,
          preferredLang: lang,
          role,
          batchCode: role === "STUDENT" ? batchCode.trim() || undefined : undefined,
        });
        if ("requiresVerification" in res && res.requiresVerification) {
          setEmail(res.email);
          setPassword("");
          goTo("verify", { startCooldown: true });
        } else if ("token" in res) {
          setStoredToken(res.token);
          leaveTo(() => onAuthenticated(res.user, true));
        }
      } else if (mode === "verify") {
        const res = await api.verifyEmail(email.trim(), otp);
        setOtpSuccess(true);
        if (!prefersReducedMotion()) await new Promise((r) => window.setTimeout(r, 780));
        setStoredToken(res.token);
        leaveTo(() => onAuthenticated(res.user, true));
      } else if (mode === "forgot") {
        await api.forgotPassword(email.trim());
        setPassword("");
        goTo("reset", { notice: t("auth.codeResent"), startCooldown: true });
      } else if (mode === "reset") {
        await api.resetPassword(email.trim(), otp, password);
        setOtpSuccess(true);
        if (!prefersReducedMotion()) await new Promise((r) => window.setTimeout(r, 780));
        setPassword("");
        goTo("login", { notice: t("auth.resetSuccess") });
      }
    } catch (err) {
      if (mode === "login" && err instanceof ApiError && err.status === 403 && err.code === "EMAIL_NOT_VERIFIED") {
        const target = err.email ?? email.trim();
        setEmail(target);
        setPassword("");
        goTo("verify", { notice: t("auth.emailNotVerified") });
        void resend("VERIFY", target, true, true);
      } else if (mode === "verify" || mode === "reset") {
        setOtpShake((n) => n + 1);
        setError(err instanceof ApiError && (err.status === 400 || err.status === 401 || err.status === 410)
          ? t("auth.invalidCode")
          : mode === "verify" ? t("auth.verifyError") : t("auth.resetError"));
      } else if (mode === "forgot") {
        // Still advance: the endpoint is generic and must not leak account existence.
        setPassword("");
        goTo("reset", { notice: t("auth.codeResent"), startCooldown: true });
      } else {
        setError(mode === "login" ? t("auth.error") : t("auth.registerError"));
      }
    } finally {
      setLoading(false);
    }
  }

  const heading = {
    login: t("auth.welcomeBack"),
    register: t("auth.welcomeRegister"),
    verify: t("auth.verifyTitle"),
    forgot: t("auth.forgotTitle"),
    reset: t("auth.resetTitle"),
  }[mode];
  const subheading = {
    login: t("auth.loginSub"),
    register: t("auth.registerSub"),
    verify: t("auth.verifySub", { email: email.trim() }),
    forgot: t("auth.forgotSub"),
    reset: t("auth.resetSub", { email: email.trim() }),
  }[mode];
  const submitLabel = loading
    ? { login: t("auth.submitting"), register: t("auth.registering"), verify: t("auth.verifying"), forgot: t("auth.forgotSending"), reset: t("auth.resetting") }[mode]
    : { login: t("auth.signInBtn"), register: t(role === "TEACHER" ? "auth.registerTeacherBtn" : "auth.registerBtn"), verify: t("auth.verifyBtn"), forgot: t("auth.forgotBtn"), reset: t("auth.resetBtn") }[mode];

  const resendRow = (purpose: OtpPurpose) => (
    <div className="flex items-center justify-center gap-2 text-sm">
      <button
        type="button"
        data-allow-paste
        disabled={resending || cooldown > 0}
        onClick={() => void resend(purpose)}
        aria-live="polite"
        className="min-h-11 rounded-full px-3 font-semibold text-[#3c4f3a] underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] disabled:cursor-not-allowed disabled:font-medium disabled:text-[#8A918B] disabled:no-underline"
      >
        {resending ? t("auth.resending") : cooldown > 0 ? t("auth.resendIn", { seconds: cooldown }) : t("auth.resendCode")}
      </button>
    </div>
  );

  return (
    <div data-allow-paste className={`login-atmosphere relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-10${leaving ? " auth-leaving" : ""}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span className="login-wave" />
        <span className="login-wave" />
        <span className="login-wave" />
      </div>

      <div className="auth-card relative z-10 w-full max-w-[440px] rounded-[28px] border border-[#E7E1D1] bg-[#FFFDF8]/95 px-6 py-8 shadow-[0_1px_2px_rgba(42,45,36,.05),0_24px_60px_-12px_rgba(60,79,58,.22)] backdrop-blur-xl sm:px-9 sm:py-10">
        <div className={`${showTabs ? "mb-8" : "mb-6"} text-center`}>
          <button type="button" onClick={() => onBack && leaveTo(onBack)} aria-label={t("landing.backToLanding")} className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3c4f3a] text-white shadow-[0_10px_24px_rgba(60,79,58,.25)] transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2">
            {mode === "verify" ? <MailCheck className="h-6 w-6" strokeWidth={1.8} /> : <Logo className="h-9 w-9" />}
          </button>
          <p className="mt-5 text-[11px] font-semibold uppercase tracking-[.22em] text-[#7A6A45]">{t("appTitle")}</p>
          <h1 className="landing-serif mt-2 text-[32px] leading-tight text-[#2a2d24]">{heading}</h1>
          <p className="mx-auto mt-2 max-w-[38ch] break-words text-sm leading-relaxed text-[#65685c]">{subheading}</p>
        </div>

        {showTabs && (
          <div className="relative mb-7 grid grid-cols-2 rounded-full border border-[#E7E1D1] bg-[#F3EFE3] p-1" role="tablist" aria-label={t("appTitle")}>
            <span
              aria-hidden="true"
              className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow-[0_2px_10px_rgba(42,45,36,.12)] transition-transform duration-300 ease-out"
              style={{ transform: mode === "register" ? "translateX(100%)" : "translateX(0)" }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => goTo("login")}
              className={`relative z-10 min-h-11 rounded-full text-sm font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${
                mode === "login" ? "text-[#3c4f3a]" : "text-[#65685c] hover:text-[#2a2d24]"
              }`}
            >
              {t("auth.loginTab")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => goTo("register")}
              className={`relative z-10 min-h-11 rounded-full text-sm font-semibold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${
                mode === "register" ? "text-[#3c4f3a]" : "text-[#65685c] hover:text-[#2a2d24]"
              }`}
            >
              {t("auth.registerTab")}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className={mode === "reset" ? "space-y-4" : "space-y-5"} noValidate={mode === "verify" || mode === "reset"}>
          {mode === "register" && (
            <fieldset>
              <legend className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">{t("auth.roleLabel")}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["STUDENT", "TEACHER"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setRole(option)}
                    aria-pressed={role === option}
                    className={`min-h-11 rounded-2xl border px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] ${role === option ? "border-[#3c4f3a] bg-[#3c4f3a] text-white" : "border-[#E7E1D1] bg-white text-[#65685c] hover:text-[#2a2d24]"}`}
                  >
                    {option === "STUDENT" ? t("auth.roleStudent") : t("auth.roleTeacher")}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {mode === "register" && (
            <div>
              <label htmlFor="auth-name" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
                {t("auth.name")}
              </label>
              <input
                id="auth-name"
                data-allow-paste
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-field auth-input min-h-12 w-full px-4 py-3 text-[15px]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
              {t("auth.email")}
            </label>
            <input
              id="auth-email"
              data-allow-paste
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmailTouched(true)}
              aria-invalid={showEmailError}
              aria-describedby={showEmailError ? "auth-email-error" : undefined}
              className={`input-field auth-input min-h-12 w-full px-4 py-3 text-[15px] ${showEmailError ? "border-[#D98A7E] focus:border-[#A3392F]" : ""}`}
            />
            {showEmailError && (
              <p id="auth-email-error" role="alert" className="mt-1.5 text-xs font-medium text-[#A3392F]">
                {t("auth.invalidEmail")}
              </p>
            )}
          </div>

          {(mode === "verify" || mode === "reset") && (
            <OtpInputs value={otp} onChange={setOtp} disabled={loading} shakeSignal={otpShake} success={otpSuccess} idPrefix={mode === "verify" ? "auth-verify-otp" : "auth-reset-otp"} />
          )}

          {mode !== "verify" && mode !== "forgot" && (
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <label htmlFor="auth-password" className="block text-[13px] font-semibold tracking-wide text-[#3D4742]">
                  {mode === "reset" ? t("auth.newPassword") : t("auth.password")}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => { setPassword(""); goTo("forgot"); }}
                    className="min-h-8 shrink-0 rounded-full px-2 text-[13px] font-semibold text-[#3c4f3a] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
                  >
                    {t("auth.forgotPassword")}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  data-allow-paste
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={showStrength ? "new-password" : "current-password"}
                  minLength={showStrength ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={showStrength ? "auth-password-hint" : undefined}
                  className="input-field auth-input min-h-12 w-full px-4 py-3 pr-12 text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                  aria-pressed={showPassword}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#65685c] transition-colors hover:bg-[#F5F4EF] hover:text-[#3c4f3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.8} /> : <Eye className="h-4 w-4" strokeWidth={1.8} />}
                </button>
              </div>
              {showStrength && (
                <div className="mt-2">
                  <div className="flex gap-1.5" role="progressbar" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4} aria-label={t("auth.passwordStrength")}>
                    {[1, 2, 3, 4].map((segment) => (
                      <span key={segment} className="h-1.5 flex-1 rounded-full transition-colors duration-300" style={{ backgroundColor: segment <= strength ? strengthColor : "#e3dfd2" }} />
                    ))}
                  </div>
                  <p id="auth-password-hint" aria-live="polite" className="mt-1.5 text-xs text-[#65685c]">
                    {password ? <><span className="font-semibold" style={{ color: strengthColor }}>{t("auth.passwordStrength")}: {strengthLabel}</span>{" · "}</> : null}
                    {t("auth.passwordHint")}
                  </p>
                </div>
              )}
            </div>
          )}

          {mode === "register" && role === "STUDENT" && (
            <div>
              <label htmlFor="auth-batch" className="mb-1.5 block text-[13px] font-semibold tracking-wide text-[#3D4742]">
                {t("auth.batchCode")}
              </label>
              <input
                id="auth-batch"
                data-allow-paste
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="input-field auth-input min-h-12 w-full px-4 py-3 text-[15px]"
              />
            </div>
          )}

          {notice && !error && (
            <div role="status" className="rounded-2xl border border-[#D8DFC9] bg-[#F2F5EA] px-3.5 py-2.5 text-xs leading-relaxed text-[#3c4f3a]">
              {notice}
            </div>
          )}
          {error && (
            <div role="alert" className="alert-error px-3 py-2 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="btn-primary btn-pill min-h-12 w-full py-3 text-[15px]"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitLabel}
          </button>

          {mode === "login" && (
            <div className="pt-1">
              <div className="mb-4 flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-[#E7E1D1]" />
                <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#8A918B]">or</span>
                <span className="h-px flex-1 bg-[#E7E1D1]" />
              </div>
              <button
                type="button"
                onClick={() => void handleJudgeDemo()}
                disabled={loading || judgeLoading}
                aria-busy={judgeLoading}
                className="btn-secondary btn-pill min-h-12 w-full py-3 text-[15px] font-semibold"
              >
                {judgeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />}
                {judgeLoading ? t("auth.judgeDemoLoading") : t("auth.judgeDemoBtn")}
              </button>
              <p className="mt-2 text-center text-xs leading-relaxed text-[#65685c]">{t("auth.judgeDemoHint")}</p>
            </div>
          )}

          {mode === "verify" && resendRow("VERIFY")}
          {mode === "reset" && resendRow("RESET")}

          {!showTabs && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => { setPassword(""); goTo("login"); }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[#65685c] underline-offset-4 transition-colors hover:text-[#3c4f3a] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                {t("auth.backToSignIn")}
              </button>
            </div>
          )}
        </form>
        <p className="mt-6 text-center text-xs text-[#8A918B]">{t("landing.poweredBy")} <span className="font-semibold text-[#3c4f3a]">Geniffy</span></p>
      </div>
      {leaving && <BootLoader entering />}
    </div>
  );
}
