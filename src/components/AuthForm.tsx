"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { useAuth, useSettings } from "@/components/providers";
import { signIn, signUp } from "@/lib/api";
import { LANGUAGE_SHORT, type Language } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** bcrypt ignores everything beyond 72 bytes. */
const MAX_PASSWORD = 72;
const MIN_PASSWORD = 8;
const MIN_NAME = 2;

/** API error codes mapped to the i18n key that explains them. */
const ERROR_KEYS: Record<string, string> = {
  invalid_email: "auth.invalidEmail",
  weak_password: "auth.weakPassword",
  email_taken: "auth.emailTaken",
  invalid_credentials: "auth.wrongCredentials",
  db_not_configured: "auth.dbUnavailable",
  google_config: "auth.googleUnavailable",
  google_denied: "auth.failed",
  google_state: "auth.failed",
  google_code: "auth.failed",
  google_failed: "auth.failed",
  login_failed: "auth.failed",
  register_failed: "auth.failed",
};

const LANGUAGES: Language[] = ["vi", "en", "zh"];

interface AuthFormValues {
  name: string;
  email: string;
  password: string;
}

/** Only same-origin paths are accepted, so `?next=` cannot leave the app. */
function safeNext(value?: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

interface AuthPageProps {
  mode: "signin" | "signup";
  /** `?next=` target, resolved on the server. */
  nextPath?: string;
  /** `?error=` code set by the OAuth callback, resolved on the server. */
  errorCode?: string;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[1.15rem] w-[1.15rem]">
      <path
        fill="#4285f4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.4a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.6-5.2 3.6-8.8Z"
      />
      <path
        fill="#34a853"
        d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#fbbc05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7H1.4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path
        fill="#ea4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.7l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"
      />
    </svg>
  );
}

/**
 * One validation message, printed directly under the input it belongs to.
 * `message` is an i18n key so the text follows the selected language.
 */
function FieldError({ id, message }: { id: string; message?: string }) {
  const { t } = useSettings();
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-2xs font-bold text-[#b4442a] sm:mt-2 sm:text-xs">
      <AlertCircle size={13} className="mt-px h-[0.8125rem] w-[0.8125rem] shrink-0 sm:h-[0.875rem] sm:w-[0.875rem]" />
      <span>{t(message)}</span>
    </p>
  );
}

export function AuthPage({ mode, nextPath, errorCode }: AuthPageProps) {
  const router = useRouter();
  const { t, language, updateSettings } = useSettings();
  const { setUser, user, ready } = useAuth();
  // Query params arrive as props, so the first client render already matches
  // the server HTML — no `useSearchParams` suspension, no hydration drift.
  const destination = safeNext(nextPath);
  const isSignUp = mode === "signup";

  const [reveal, setReveal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErrorKey, setFormErrorKey] = useState(() => ERROR_KEYS[errorCode ?? ""] ?? "");

  // Signed-in visitors have nothing to do here. The proxy already redirects a
  // full page load; this covers client-side navigations and cached payloads.
  useEffect(() => {
    if (ready && user) router.replace(destination);
  }, [ready, user, destination, router]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AuthFormValues>({
    mode: "onTouched",
    defaultValues: { name: "", email: "", password: "" },
  });

  const submit = handleSubmit(async ({ name, email, password }) => {
    if (submitting) return;
    setFormErrorKey("");
    setSubmitting(true);
    try {
      const address = email.trim().toLowerCase();
      const result = isSignUp
        ? await signUp({ name: name.trim(), email: address, password })
        : await signIn(address, password);

      if (result.user) {
        setUser(result.user);
        window.location.assign(destination);
        return;
      }
      setFormErrorKey(result.error ? ERROR_KEYS[result.error] ?? "auth.failed" : "auth.failed");
    } catch {
      setFormErrorKey("auth.failed");
    }
    setSubmitting(false);
  });

  const features = isSignUp
    ? ["auth.featureStreak", "auth.featureWords", "auth.featureSchedule"]
    : ["auth.featureStreak", "auth.featureSchedule", "auth.featureWords"];

  // One input skin: the border and tint flip to coral while the field is invalid.
  const fieldClass = (invalid: boolean) =>
    cn(
      "h-12 w-full rounded-xl border bg-cream pl-11 pr-3.5 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:bg-paper focus:ring-4 sm:h-14 sm:rounded-2xl sm:pl-12 sm:pr-4 sm:text-base",
      invalid
        ? "border-coral bg-coral-soft/30 focus:border-coral focus:ring-coral/15"
        : "border-line focus:border-primary/40 focus:ring-primary/10"
    );

  return (
    <main className="min-h-dvh bg-[#fbf8f3] lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
      {/* Brand side: the photo fills the whole column and a dark scrim keeps the
          copy readable, so no flat colour panel frames the page. */}
      <section className="relative hidden overflow-hidden px-12 py-10 text-white lg:flex lg:flex-col xl:px-16">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/assets/images/auth-form-thumb.avif"
          alt=""
          aria-hidden="true"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#140d24]/95 via-[#1b1233]/78 to-[#1b1233]/45"
        />
        <Link href="/" className="relative flex items-center gap-2.5" aria-label="Lexio — home">
          <LogoMark size={38} />
          <span className="font-display text-xl font-extrabold text-white">
            Lex<span className="text-sun">io</span>
          </span>
        </Link>

        <div className="relative my-auto max-w-xl py-10">
          <h1 className="mt-7 font-display text-4xl font-extrabold leading-tight text-balance">
            {t(isSignUp ? "auth.signUpTitle" : "auth.signInTitle")}
          </h1>
          <p className="mt-4 text-base font-medium leading-relaxed text-white/80">
            {t(isSignUp ? "auth.signUpSubtitle" : "auth.signInSubtitle")}
          </p>

          <ul className="mt-9 space-y-4">
            {features.map((key) => (
              <li key={key} className="flex items-start gap-3 text-base font-semibold text-white/90">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <Check size={13} />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>
        </div>


      </section>

      {/* Form side */}
      <div className="flex min-h-dvh flex-col px-4 py-4 sm:px-8 sm:py-8">
        <div className="flex items-center justify-end gap-3">
          <div className="flex items-center gap-1 rounded-full border border-line bg-paper/80 p-1">
            {LANGUAGES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => updateSettings({ language: item })}
                aria-pressed={language === item}
                className={cn(
                  "min-w-8 rounded-full px-2 py-1 text-2xs font-extrabold transition-colors sm:min-w-9 sm:px-2.5 sm:py-1.5",
                  language === item ? "bg-primary text-white" : "text-muted hover:text-ink"
                )}
              >
                {LANGUAGE_SHORT[item]}
              </button>
            ))}
          </div>
        </div>

        {/* The card stays compact on phones and keeps the roomier desktop
            proportions from `sm` up, centred in the remaining height. */}
        <div className="flex flex-1 items-center justify-center py-4 sm:py-8">
          <section className="card-surface animate-fade-up w-full max-w-[25rem] rounded-[26px] p-5 sm:max-w-[34rem] sm:rounded-[32px] sm:p-9">
            {/* Brand lockup sits above the heading, so the card introduces itself
                and doubles as a way back home. */}
            <Link href="/" aria-label="Lexio — home" className="flex w-fit items-center gap-2.5">
              <LogoMark size={32} />
              <span className="font-display text-lg font-extrabold leading-none text-ink sm:text-xl">
                Lex<span className="gradient-text">io</span>
              </span>
            </Link>
            <h2 className="mt-4 font-display text-2xl font-extrabold leading-tight text-ink sm:mt-5 sm:text-3xl">
              {t(isSignUp ? "auth.signUpTitle" : "auth.signInTitle")}
            </h2>
            <p className="mt-1 text-sm font-semibold leading-relaxed text-muted sm:mt-1.5">
              {t(isSignUp ? "auth.signUpSubtitle" : "auth.signInSubtitle")}
            </p>

            {/* Inputs are uncontrolled react-hook-form fields: each one owns its
                rule set and prints its own message underneath. */}
            <form onSubmit={submit} noValidate className="mt-5 space-y-3.5 sm:mt-7 sm:space-y-4">
              {isSignUp && (
                <div>
                  <label htmlFor="auth-name" className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.12em] text-muted sm:mb-1.5 sm:text-xs sm:tracking-[0.14em]">
                    {t("auth.name")}
                  </label>
                  <span className="relative block">
                    <UserRound size={16} className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted sm:left-4 sm:h-[1.125rem] sm:w-[1.125rem]" />
                    <input
                      id="auth-name"
                      placeholder={t("auth.namePlaceholder")}
                      autoComplete="name"
                      maxLength={80}
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? "auth-name-error" : undefined}
                      className={fieldClass(Boolean(errors.name))}
                      {...register("name", {
                        required: "auth.required",
                        validate: (value) => value.trim().length >= MIN_NAME || "auth.nameShort",
                      })}
                    />
                  </span>
                  <FieldError id="auth-name-error" message={errors.name?.message} />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.12em] text-muted sm:mb-1.5 sm:text-xs sm:tracking-[0.14em]">
                  {t("auth.email")}
                </label>
                <span className="relative block">
                  <Mail size={16} className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted sm:left-4 sm:h-[1.125rem] sm:w-[1.125rem]" />
                  <input
                    id="auth-email"
                    type="email"
                    inputMode="email"
                    placeholder={t("auth.emailPlaceholder")}
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? "auth-email-error" : undefined}
                    className={fieldClass(Boolean(errors.email))}
                    {...register("email", {
                      required: "auth.required",
                      pattern: { value: EMAIL_PATTERN, message: "auth.invalidEmail" },
                    })}
                  />
                </span>
                <FieldError id="auth-email-error" message={errors.email?.message} />
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.12em] text-muted sm:mb-1.5 sm:text-xs sm:tracking-[0.14em]">
                  {t("auth.password")}
                </label>
                <span className="relative block">
                  <LockKeyhole size={16} className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted sm:left-4 sm:h-[1.125rem] sm:w-[1.125rem]" />
                  <input
                    id="auth-password"
                    type={reveal ? "text" : "password"}
                    placeholder={t("auth.passwordPlaceholder")}
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? "auth-password-error" : undefined}
                    className={cn(fieldClass(Boolean(errors.password)), "pr-11 sm:pr-12")}
                    {...register("password", {
                      required: "auth.required",
                      minLength: { value: MIN_PASSWORD, message: "auth.weakPassword" },
                      maxLength: { value: MAX_PASSWORD, message: "auth.weakPassword" },
                    })}
                  />
                  <button
                    type="button"
                    onClick={() => setReveal((current) => !current)}
                    aria-label={t("auth.password")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted transition-colors hover:bg-paper hover:text-ink sm:right-3"
                  >
                    {reveal ? <EyeOff size={16} className="h-4 w-4 sm:h-[1.0625rem] sm:w-[1.0625rem]" /> : <Eye size={16} className="h-4 w-4 sm:h-[1.0625rem] sm:w-[1.0625rem]" />}
                  </button>
                </span>
                <FieldError id="auth-password-error" message={errors.password?.message} />
              </div>

              {/* Server-side rejections (taken email, wrong password…) stay above the CTA. */}
              {formErrorKey && (
                <div className="flex items-start gap-2 rounded-xl bg-coral-soft px-3.5 py-2.5 text-xs font-bold text-[#b4442a] sm:rounded-2xl sm:px-4 sm:py-3 sm:text-sm">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <span>{t(formErrorKey)}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-1 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-extrabold text-white shadow-[0_12px_24px_-12px_rgba(108,76,241,0.8)] outline-none transition-all hover:bg-primary-deep focus-visible:ring-4 focus-visible:ring-primary/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-14 sm:rounded-2xl sm:text-[0.9375rem]"
              >
                {submitting ? (
                  <Loader2 size={16} className="h-4 w-4 animate-spin sm:h-[1.0625rem] sm:w-[1.0625rem]" />
                ) : (
                  <ArrowRight size={16} className="h-4 w-4 sm:h-[1.0625rem] sm:w-[1.0625rem]" />
                )}
                {t(submitting ? "auth.working" : isSignUp ? "auth.signUp" : "auth.signIn")}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-2xs font-extrabold uppercase tracking-[0.16em] text-muted sm:my-6">
              <span className="h-px flex-1 bg-line" />
              {t("auth.or")}
              <span className="h-px flex-1 bg-line" />
            </div>

            <a
              href="/api/auth/google"
              className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-line bg-paper text-sm font-bold text-ink transition-all hover:border-primary/30 hover:bg-primary-soft/40 sm:h-12 sm:rounded-2xl"
            >
              <GoogleMark />
              {t("auth.google")}
            </a>

            <p className="mt-6 text-center text-sm font-bold text-muted sm:mt-7">
              {t(isSignUp ? "auth.haveAccount" : "auth.noAccount")}{" "}
              <Link
                href={isSignUp ? "/signin" : "/signup"}
                className="font-extrabold text-primary hover:underline"
              >
                {t(isSignUp ? "auth.toSignIn" : "auth.toSignUp")}
              </Link>
            </p>

            {isSignUp && (
              <p className="mt-2.5 text-center text-xs font-semibold leading-relaxed text-muted/80 sm:mt-3">
                {t("auth.passwordHint")}
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
