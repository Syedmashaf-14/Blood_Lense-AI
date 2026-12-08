import {
  ChangeEvent,
  DragEvent,
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import {
  LoginUserSchema,
  RegisterUserSchema,
  UpdateProfileSchema,
  VerifyOtpSchema,
  formatZodError,
  getPasswordChecks,
  validateEmail,
  validateFullName,
  validatePrompt,
  validateStrongPassword,
  validateTitle,
  validateUploadFile,
} from "./lib/validation";

type Task =
  | "Detection"
  | "Detection with Morphology"
  | "Segmentation"
  | "Classification"
  | "Masked Language Modeling"
  | "Question Answering";

type Role = "admin" | "researcher";

type NavSection = "analysis" | "history" | "team" | "settings";

type AuthMode = "login" | "register" | "verify" | "forgot" | "recovery";

interface UserAccount {
  id: string;
  name: string;
  email: string;
  password?: string;
  role: Role;
  title: string;
  createdAt: string;
}

interface HistoryItem {
  id: string;
  timestamp: string;
  fileName: string;
  task: Task;
  prompt: string;
  answer: string;
  resultImage: string | null;
}

interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  unread: boolean;
}

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const ACCOUNTS_KEY = "bloodlense_accounts_v1";
const SESSION_KEY = "bloodlense_session_v1";
const HISTORY_KEY = "bloodlense_history_v1";
const ADMIN_EMAIL = "m.mashafzaidi@yahoo.com";

const DEFAULT_ACCOUNTS: UserAccount[] = [
  {
    id: "acc-admin-1",
    name: "Mashaf Zaidi",
    email: ADMIN_EMAIL,
    password: "Admin@123",
    role: "admin",
    title: "Lead Clinical Admin",
    createdAt: "2026-01-15",
  },
];

const tasks: { name: Task; short: string }[] = [
  { name: "Detection", short: "DT" },
  { name: "Detection with Morphology", short: "DM" },
  { name: "Segmentation", short: "SG" },
  { name: "Classification", short: "CL" },
  { name: "Masked Language Modeling", short: "ML" },
  { name: "Question Answering", short: "QA" },
];

function loadAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(DEFAULT_ACCOUNTS));
      return DEFAULT_ACCOUNTS;
    }
    const parsed = JSON.parse(raw) as UserAccount[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : DEFAULT_ACCOUNTS;
  } catch {
    return DEFAULT_ACCOUNTS;
  }
}

function saveAccounts(accounts: UserAccount[]) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function loadSession(accounts: UserAccount[]): UserAccount | null {
  try {
    const email =
      localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    if (!email) return null;
    return (
      accounts.find((a) => a.email.toLowerCase() === email.toLowerCase()) || null
    );
  } catch {
    return null;
  }
}

function saveSession(email: string | null, remember: boolean) {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  if (!email) return;
  if (remember) {
    localStorage.setItem(SESSION_KEY, email);
  } else {
    sessionStorage.setItem(SESSION_KEY, email);
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "BL";
}

function normalizeImageSrc(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  return `data:image/png;base64,${trimmed}`;
}

function Icon({
  children,
  size = 20,
  className = "",
  strokeWidth = 1.8,
}: {
  children: ReactNode;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function BrandMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <img
        src="/blood-lense-logo.png?v=2"
        alt="Blood Lense logo"
        className="brand-logo-img"
      />
    </div>
  );
}

function PasswordChecklist({ password }: { password: string }) {
  const checks = getPasswordChecks(password);
  return (
    <ul className="pw-checklist" aria-label="Password requirements">
      {checks.map((item) => (
        <li key={item.id} className={item.passed ? "passed" : ""}>
          <span>{item.passed ? "✓" : "•"}</span>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function LoginPage({
  initialMode,
  initialBannerError,
  onLogin,
  onSignUp,
  onVerifyOtp,
  onResendVerification,
  onResetPassword,
  onCompleteRecovery,
}: {
  initialMode: AuthMode;
  initialBannerError: string;
  onLogin: (
    email: string,
    password: string,
    remember: boolean,
  ) => Promise<{ error: string | null; unverifiedEmail?: string }>;
  onSignUp: (
    name: string,
    email: string,
    title: string,
    password: string,
    remember: boolean,
  ) => Promise<{
    error: string | null;
    needsVerification?: boolean;
    verifiedEmail?: string;
  }>;
  onVerifyOtp: (
    email: string,
    otp: string,
    remember: boolean,
  ) => Promise<{ error: string | null }>;
  onResendVerification: (email: string) => Promise<string | null>;
  onResetPassword: (
    email: string,
    newPassword: string,
  ) => Promise<{ error: string | null; info?: string }>;
  onCompleteRecovery: (newPassword: string) => Promise<string | null>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState(initialBannerError);
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendMessage, setResendMessage] = useState("");

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regTitle, setRegTitle] = useState("Clinical Researcher");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [modalError, setModalError] = useState("");
  const [modalSuccess, setModalSuccess] = useState("");

  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotPassword, setForgotPassword] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirm, setRecoveryConfirm] = useState("");

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialBannerError) setError(initialBannerError);
  }, [initialBannerError]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown((prev) => Math.max(0, prev - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const handleResend = async (targetEmail: string) => {
    if (!targetEmail || resendCooldown > 0) return;
    setResendMessage("");
    setModalError("");
    const err = await onResendVerification(targetEmail);
    if (err) {
      setModalError(err);
      return;
    }
    setResendCooldown(30);
    setResendMessage(`Verification email resent to ${targetEmail}.`);
  };

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const nextErrors: Record<string, string> = {};
    const parsed = LoginUserSchema.safeParse({ email: cleanEmail, password });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "email") nextErrors.loginEmail = issue.message;
        if (issue.path[0] === "password") nextErrors.loginPassword = issue.message;
      }
    }

    setFieldErrors(nextErrors);
    setUnverifiedEmail("");
    if (Object.keys(nextErrors).length > 0) {
      setError("Please fix the highlighted fields.");
      return;
    }

    setSubmitting(true);
    setError("");
    const res = await onLogin(cleanEmail, password, remember);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      if (res.unverifiedEmail) {
        setUnverifiedEmail(res.unverifiedEmail);
      }
    }
  };

  const submitRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = regEmail.trim().toLowerCase();
    const nextErrors: Record<string, string> = {};

    const nameErr = validateFullName(regName);
    if (nameErr) nextErrors.regName = nameErr;

    const emailErr = validateEmail(cleanEmail);
    if (emailErr) nextErrors.regEmail = emailErr;

    const titleErr = validateTitle(regTitle);
    if (titleErr) nextErrors.regTitle = titleErr;

    const pwErr = validateStrongPassword(regPassword);
    if (pwErr) nextErrors.regPassword = pwErr;

    if (regConfirm !== regPassword) {
      nextErrors.regConfirm = "Passwords do not match.";
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setModalError("Please resolve the validation errors above.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    setModalSuccess("");
    const res = await onSignUp(
      regName.trim(),
      cleanEmail,
      regTitle.trim(),
      regPassword,
      remember,
    );
    setSubmitting(false);

    if (res.error) {
      setModalError(res.error);
      return;
    }

    if (res.needsVerification) {
      setPendingVerifyEmail(res.verifiedEmail || cleanEmail);
      setOtpCode("");
      setResendCooldown(30);
      setResendMessage("");
      setMode("verify");
    }
  };

  const submitVerifyOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = VerifyOtpSchema.safeParse({
      email: pendingVerifyEmail,
      otp: otpCode,
    });
    if (!parsed.success) {
      setModalError(formatZodError(parsed.error));
      return;
    }
    setSubmitting(true);
    setModalError("");
    setResendMessage("");
    const res = await onVerifyOtp(
      parsed.data.email.toLowerCase(),
      parsed.data.otp,
      remember,
    );
    setSubmitting(false);
    if (res.error) {
      setModalError(res.error);
    }
  };

  const submitForgot = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    const emailErr = validateEmail(cleanEmail);
    if (emailErr) {
      setModalError(emailErr);
      return;
    }
    if (!isSupabaseConfigured) {
      const pwErr = validateStrongPassword(forgotPassword);
      if (pwErr) {
        setModalError(pwErr);
        return;
      }
    }
    setSubmitting(true);
    setModalError("");
    const res = await onResetPassword(cleanEmail, forgotPassword);
    setSubmitting(false);
    if (res.error) {
      setModalError(res.error);
      return;
    }
    setModalSuccess(res.info || "Password reset instructions sent.");
    setEmail(cleanEmail);
    setPassword("");
    window.setTimeout(() => {
      setMode("login");
      setModalSuccess("");
    }, 1800);
  };

  const submitRecovery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const pwErr = validateStrongPassword(recoveryPassword);
    if (pwErr) {
      setModalError(pwErr);
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setModalError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    setModalError("");
    const err = await onCompleteRecovery(recoveryPassword);
    setSubmitting(false);
    if (err) {
      setModalError(err);
    }
  };

  return (
    <main className="login-page">
      <div className="login-grain" />
      <section className="login-side">
        <div className="login-brand">
          <BrandMark />
          <div>
            <strong>BLOOD LENSE</strong>
            <span>AI PROJECT</span>
          </div>
        </div>

        <div className="login-card">
          <div className="secure-label">
            <span>SECURE ACCESS</span>
            <i />
          </div>

          {mode === "login" && (
            <>
              <h1>
                Welcome <em>back</em>
              </h1>
              <p>Enter your details to access your clinical workspace.</p>

              <form onSubmit={submitLogin} noValidate>
                <label>
                  <span>Work email</span>
                  <div
                    className={`login-input ${fieldErrors.loginEmail ? "invalid" : ""}`}
                  >
                    <Icon size={23}>
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="m3 7 9 7 9-7" />
                    </Icon>
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setFieldErrors((p) => ({ ...p, loginEmail: "" }));
                      }}
                      placeholder="name@gmail.com"
                      autoComplete="email"
                    />
                  </div>
                  {fieldErrors.loginEmail && (
                    <small className="field-error">
                      {fieldErrors.loginEmail}
                    </small>
                  )}
                </label>

                <label>
                  <span className="password-label">
                    Password
                    <button
                      type="button"
                      onClick={() => {
                        setModalError("");
                        setModalSuccess("");
                        setFieldErrors({});
                        setForgotEmail(email);
                        setForgotPassword("");
                        setMode("forgot");
                      }}
                    >
                      Forgot password?
                    </button>
                  </span>
                  <div
                    className={`login-input ${fieldErrors.loginPassword ? "invalid" : ""}`}
                  >
                    <Icon size={23}>
                      <rect x="5" y="10" width="14" height="11" rx="2" />
                      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                    </Icon>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setFieldErrors((p) => ({ ...p, loginPassword: "" }));
                      }}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                    />
                    <button
                      className="reveal-button"
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                    >
                      <Icon size={22}>
                        <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
                        <circle cx="12" cy="12" r="2.5" />
                        {!showPassword && <path d="m4 4 16 16" />}
                      </Icon>
                    </button>
                  </div>
                  {fieldErrors.loginPassword && (
                    <small className="field-error">
                      {fieldErrors.loginPassword}
                    </small>
                  )}
                </label>

                <label className="remember-row">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                  />
                  <span className="custom-check">
                    <Icon size={14} strokeWidth={2.8}>
                      <path d="M5 13l4 4L19 7" />
                    </Icon>
                  </span>
                  Keep me signed in on this device
                </label>

                {error && <div className="login-error">{error}</div>}
                {unverifiedEmail && (
                  <button
                    type="button"
                    className="resend-inline-btn"
                    disabled={resendCooldown > 0}
                    onClick={() => {
                      setPendingVerifyEmail(unverifiedEmail);
                      setMode("verify");
                      handleResend(unverifiedEmail);
                    }}
                  >
                    Resend verification email to {unverifiedEmail}
                  </button>
                )}

                <button
                  className="signin-button"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "Signing in..." : "Sign In to BloodLense"}
                  <Icon size={22}>
                    <path d="M4 12h16M15 7l5 5-5 5" />
                  </Icon>
                </button>
              </form>

              <div className="request-access">
                New to BloodLense?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setModalError("");
                    setModalSuccess("");
                    setFieldErrors({});
                    setMode("register");
                  }}
                >
                  Request access
                </button>
              </div>
            </>
          )}

          {mode === "register" && (
            <>
              <h1>
                Create <em>account</em>
              </h1>
              <p>Register a new Blood Lense clinical researcher account.</p>

              <form onSubmit={submitRegister} noValidate>
                <label>
                  <span>Full name</span>
                  <div
                    className={`login-input ${fieldErrors.regName ? "invalid" : ""}`}
                  >
                    <Icon size={20}>
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </Icon>
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => {
                        setRegName(e.target.value);
                        setFieldErrors((p) => ({ ...p, regName: "" }));
                      }}
                      placeholder="Dr. Sara Khan"
                    />
                  </div>
                  {fieldErrors.regName && (
                    <small className="field-error">{fieldErrors.regName}</small>
                  )}
                </label>

                <label>
                  <span>Work email</span>
                  <div
                    className={`login-input ${fieldErrors.regEmail ? "invalid" : ""}`}
                  >
                    <Icon size={20}>
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="m3 7 9 7 9-7" />
                    </Icon>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => {
                        setRegEmail(e.target.value);
                        setFieldErrors((p) => ({ ...p, regEmail: "" }));
                      }}
                      placeholder="sara@gmail.com"
                    />
                  </div>
                  {fieldErrors.regEmail && (
                    <small className="field-error">
                      {fieldErrors.regEmail}
                    </small>
                  )}
                </label>

                <label>
                  <span>Role / Department</span>
                  <div
                    className={`login-input ${fieldErrors.regTitle ? "invalid" : ""}`}
                  >
                    <Icon size={20}>
                      <path d="M9 3h6M10 3v5l-5 9a2.7 2.7 0 0 0 2.4 4h9.2a2.7 2.7 0 0 0 2.4-4l-5-9V3" />
                    </Icon>
                    <input
                      type="text"
                      value={regTitle}
                      onChange={(e) => {
                        setRegTitle(e.target.value);
                        setFieldErrors((p) => ({ ...p, regTitle: "" }));
                      }}
                      placeholder="Hematology Researcher"
                    />
                  </div>
                  {fieldErrors.regTitle && (
                    <small className="field-error">
                      {fieldErrors.regTitle}
                    </small>
                  )}
                </label>

                <div className="register-passwords">
                  <label>
                    <span>Password</span>
                    <div
                      className={`login-input ${fieldErrors.regPassword ? "invalid" : ""}`}
                    >
                      <input
                        type={showRegPassword ? "text" : "password"}
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value);
                          setFieldErrors((p) => ({ ...p, regPassword: "" }));
                        }}
                        placeholder="Strong password"
                      />
                      <button
                        className="reveal-button"
                        type="button"
                        onClick={() => setShowRegPassword((v) => !v)}
                        aria-label={
                          showRegPassword ? "Hide password" : "Show password"
                        }
                      >
                        <Icon size={18}>
                          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
                          <circle cx="12" cy="12" r="2.5" />
                          {!showRegPassword && <path d="m4 4 16 16" />}
                        </Icon>
                      </button>
                    </div>
                  </label>
                  <label>
                    <span>Confirm</span>
                    <div
                      className={`login-input ${fieldErrors.regConfirm ? "invalid" : ""}`}
                    >
                      <input
                        type={showRegPassword ? "text" : "password"}
                        value={regConfirm}
                        onChange={(e) => {
                          setRegConfirm(e.target.value);
                          setFieldErrors((p) => ({ ...p, regConfirm: "" }));
                        }}
                        placeholder="Repeat password"
                      />
                    </div>
                  </label>
                </div>

                <PasswordChecklist password={regPassword} />

                {fieldErrors.regPassword && (
                  <small className="field-error">
                    {fieldErrors.regPassword}
                  </small>
                )}
                {fieldErrors.regConfirm && (
                  <small className="field-error">
                    {fieldErrors.regConfirm}
                  </small>
                )}
                {modalError && <div className="login-error">{modalError}</div>}

                <button
                  className="signin-button"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting
                    ? "Creating account..."
                    : "Create Account & Verify Email"}
                  <Icon size={22}>
                    <path d="M4 12h16M15 7l5 5-5 5" />
                  </Icon>
                </button>
              </form>

              <div className="request-access">
                Already have access?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setModalError("");
                    setFieldErrors({});
                    setMode("login");
                  }}
                >
                  Back to sign in
                </button>
              </div>
            </>
          )}

          {mode === "verify" && (
            <>
              <h1>
                Verify <em>email</em>
              </h1>
              <p>
                Enter the 6-digit verification code sent to{" "}
                <strong>{pendingVerifyEmail}</strong>.
              </p>

              <form onSubmit={submitVerifyOtp} noValidate>
                <label>
                  <span>6-Digit Verification Code</span>
                  <div className="login-input otp-input-wrap">
                    <Icon size={20}>
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="m3 7 9 7 9-7" />
                    </Icon>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                        setModalError("");
                      }}
                      placeholder="000000"
                      className="otp-input"
                      autoComplete="one-time-code"
                    />
                  </div>
                </label>

                {modalError && <div className="login-error">{modalError}</div>}
                {resendMessage && (
                  <div className="login-success">{resendMessage}</div>
                )}

                <button
                  type="submit"
                  className="signin-button"
                  disabled={submitting || otpCode.length !== 6}
                >
                  {submitting
                    ? "Verifying code..."
                    : "Verify Code & Create Account"}
                  <Icon size={20}>
                    <path d="M4 12h16M15 7l5 5-5 5" />
                  </Icon>
                </button>
              </form>

              <div className="verify-actions">
                <button
                  type="button"
                  className="secondary-btn verify-resend-btn"
                  disabled={resendCooldown > 0 || submitting}
                  onClick={() => handleResend(pendingVerifyEmail)}
                >
                  {resendCooldown > 0
                    ? `Resend 6-digit code (${resendCooldown}s)`
                    : "Resend 6-digit code"}
                </button>
              </div>

              <div className="request-access">
                Entered the wrong email?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setModalError("");
                    setResendMessage("");
                    setMode("register");
                  }}
                >
                  Back to registration
                </button>
              </div>
            </>
          )}

          {mode === "forgot" && (
            <>
              <h1>
                Reset <em>password</em>
              </h1>
              <p>
                {isSupabaseConfigured
                  ? "Enter your work email to receive a password reset link."
                  : "Enter your work email and choose a new password."}
              </p>

              <form onSubmit={submitForgot} noValidate>
                <label>
                  <span>Work email</span>
                  <div className="login-input">
                    <Icon size={20}>
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="m3 7 9 7 9-7" />
                    </Icon>
                    <input
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="name@gmail.com"
                    />
                  </div>
                </label>

                {!isSupabaseConfigured && (
                  <>
                    <label>
                      <span>New password</span>
                      <div className="login-input">
                        <Icon size={20}>
                          <rect x="5" y="10" width="14" height="11" rx="2" />
                          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                        </Icon>
                        <input
                          type="password"
                          value={forgotPassword}
                          onChange={(e) => setForgotPassword(e.target.value)}
                          placeholder="Strong password"
                        />
                      </div>
                    </label>
                    <PasswordChecklist password={forgotPassword} />
                  </>
                )}

                {modalError && <div className="login-error">{modalError}</div>}
                {modalSuccess && (
                  <div className="login-success">{modalSuccess}</div>
                )}

                <button
                  className="signin-button"
                  type="submit"
                  disabled={submitting}
                >
                  {isSupabaseConfigured ? "Send Reset Link" : "Update Password"}
                </button>
              </form>

              <div className="request-access">
                Remembered it?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setModalError("");
                    setMode("login");
                  }}
                >
                  Back to sign in
                </button>
              </div>
            </>
          )}

          {mode === "recovery" && (
            <>
              <h1>
                New <em>password</em>
              </h1>
              <p>Choose a strong new password for your Blood Lense account.</p>

              <form onSubmit={submitRecovery} noValidate>
                <label>
                  <span>New password</span>
                  <div className="login-input">
                    <input
                      type="password"
                      value={recoveryPassword}
                      onChange={(e) => setRecoveryPassword(e.target.value)}
                      placeholder="Strong password"
                    />
                  </div>
                </label>
                <label>
                  <span>Confirm password</span>
                  <div className="login-input">
                    <input
                      type="password"
                      value={recoveryConfirm}
                      onChange={(e) => setRecoveryConfirm(e.target.value)}
                      placeholder="Repeat new password"
                    />
                  </div>
                </label>
                <PasswordChecklist password={recoveryPassword} />

                {modalError && <div className="login-error">{modalError}</div>}

                <button
                  className="signin-button"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "Updating..." : "Save Password & Continue"}
                </button>
              </form>
            </>
          )}
        </div>

        <div className="login-footer">
          <span>HIPAA-ready security</span>
          <i />
          <span>Privacy</span>
          <i />
          <span>Support</span>
        </div>
      </section>

      <section className="login-visual">
        <div className="visual-message">
          <div className="visual-kicker">
            <i /> AI-POWERED HEMATOLOGY <i />
          </div>
          <h2>See more.</h2>
          <h3>Know sooner.</h3>
          <p>
            A unified workspace for cell detection, morphology analysis, and
            clinical insight.
          </p>
        </div>

        <div className="sample-card">
          <div className="sample-top">
            <strong>Sample analysis</strong>
            <span>
              LIVE <i />
            </span>
          </div>
          <div className="sample-cells">
            <span className="cell c1" />
            <span className="cell c2" />
            <span className="cell c3" />
            <span className="cell c4" />
            <span className="sample-box sb1">
              <b>LEUKOCYTE</b>
            </span>
            <span className="sample-box sb2">
              <b>PLATELET</b>
            </span>
            <span className="sample-box sb3">
              <b>NEUTROPHIL</b>
            </span>
          </div>
          <div className="confidence">
            <span>DETECTION CONFIDENCE</span>
            <strong>98.4%</strong>
          </div>
          <div className="signal">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>

        <div className="care-line">
          <i /> BUILT FOR CLARITY. DESIGNED FOR CARE. <i />
        </div>
      </section>
    </main>
  );
}

function Workspace({
  currentUser,
  accounts,
  onUpdateAccounts,
  onUpdateProfile,
  onChangePassword,
  onLogout,
}: {
  currentUser: UserAccount;
  accounts: UserAccount[];
  onUpdateAccounts: (next: UserAccount[]) => void;
  onUpdateProfile: (name: string, title: string) => Promise<string | null>;
  onChangePassword: (newPassword: string) => Promise<string | null>;
  onLogout: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [activeNav, setActiveNav] = useState<NavSection>("analysis");
  const [task, setTask] = useState<Task>("Detection");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">(
    "idle",
  );
  const [prompt, setPrompt] = useState("");
  const [promptError, setPromptError] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [healthOnline, setHealthOnline] = useState<boolean>(true);

  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? (JSON.parse(raw) as HistoryItem[]) : [];
    } catch {
      return [];
    }
  });

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([
    {
      id: "n-1",
      title: "Signed in",
      detail: `Active session as ${currentUser.name}`,
      time: "Just now",
      unread: true,
    },
  ]);

  // Team access form state (Admin only)
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteTitle, setInviteTitle] = useState("Clinical Researcher");
  const [inviteRole, setInviteRole] = useState<Role>("researcher");
  const [invitePassword, setInvitePassword] = useState("");
  const [teamMsg, setTeamMsg] = useState("");
  const [teamError, setTeamError] = useState("");

  // Profile settings state
  const [profileName, setProfileName] = useState(currentUser.name);
  const [profileTitle, setProfileTitle] = useState(currentUser.title);
  const [settingsMsg, setSettingsMsg] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwError, setPwError] = useState("");

  const promptRequired =
    task === "Question Answering" || task === "Masked Language Modeling";

  const checkHealth = useCallback(async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${API_BASE_URL}/health`, {
        method: "GET",
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      setHealthOnline(res.ok);
    } catch {
      setHealthOnline(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const interval = window.setInterval(checkHealth, 15000);
    return () => window.clearInterval(interval);
  }, [checkHealth]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from("analysis_history")
        .select("id, created_at, file_name, task, prompt, answer, result_image")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false })
        .limit(30);
      if (!active || error || !data) return;
      setHistory(
        data.map((row) => ({
          id: row.id,
          timestamp: new Date(row.created_at).toLocaleString(),
          fileName: row.file_name,
          task: row.task as Task,
          prompt: row.prompt || "",
          answer: row.answer,
          resultImage: row.result_image || null,
        })),
      );
    })();
    return () => {
      active = false;
    };
  }, [currentUser.id]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    }
  }, [history]);

  useEffect(() => {
    if (activeNav === "team" && currentUser.role !== "admin") {
      setActiveNav("analysis");
    }
  }, [activeNav, currentUser.role]);

  const addNotification = (title: string, detail: string) => {
    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        title,
        detail,
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        unread: true,
      },
      ...prev.slice(0, 9),
    ]);
  };

  const loadFile = (file?: File) => {
    if (!file) return;
    const fileErr = validateUploadFile(file);
    if (fileErr) {
      setUploadError(fileErr);
      return;
    }
    setUploadError("");
    if (preview) URL.revokeObjectURL(preview);
    setSelectedFile(file);
    setPreview(URL.createObjectURL(file));
    setFileName(file.name);
    setStatus("idle");
    setAnswerText("");
    setResultImage(null);
    setErrorMessage("");
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    loadFile(event.target.files?.[0]);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    loadFile(event.dataTransfer.files?.[0]);
  };

  const removeFile = () => {
    if (preview) URL.revokeObjectURL(preview);
    setSelectedFile(null);
    setPreview(null);
    setFileName("");
    setUploadError("");
    setStatus("idle");
    setAnswerText("");
    setResultImage(null);
    setErrorMessage("");
    if (fileInput.current) fileInput.current.value = "";
  };

  const runAnalysis = async () => {
    if (!selectedFile || status === "running") return;
    const pErr = validatePrompt(prompt, promptRequired);
    if (pErr) {
      setPromptError(pErr);
      return;
    }
    setPromptError("");
    setStatus("running");
    setErrorMessage("");
    setAnswerText("");
    setResultImage(null);

    try {
      const formData = new FormData();
      formData.append("image", selectedFile);
      formData.append("task", task);
      formData.append("prompt", prompt.trim());

      const response = await fetch(`${API_BASE_URL}/predict`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as Record<string, unknown>;
      const resolvedAnswer =
        (typeof data.answer === "string" && data.answer) ||
        (typeof data.text === "string" && data.text) ||
        (typeof data.prediction === "string" && data.prediction) ||
        (typeof data.response === "string" && data.response) ||
        "Inference completed.";

      const resolvedImage = normalizeImageSrc(
        data.result_image ?? data.image ?? data.annotated_image ?? null,
      );

      setAnswerText(resolvedAnswer);
      setResultImage(resolvedImage || preview);
      setStatus("done");
      setHealthOnline(true);

      const newItem: HistoryItem = {
        id: `hist-${Date.now()}`,
        timestamp: new Date().toLocaleString(),
        fileName: selectedFile.name,
        task,
        prompt: prompt.trim(),
        answer: resolvedAnswer,
        resultImage: resolvedImage,
      };
      setHistory((prev) => [newItem, ...prev.slice(0, 29)]);

      if (supabase) {
        await supabase.from("analysis_history").insert({
          user_id: currentUser.id,
          file_name: selectedFile.name,
          task,
          prompt: prompt.trim(),
          answer: resolvedAnswer,
          result_image: resolvedImage,
        });
      }

      addNotification(
        "Analysis complete",
        `${task} finished for ${selectedFile.name}`,
      );
    } catch {
      setErrorMessage(
        "Analysis service is currently unavailable. Please try again once the inference service is active.",
      );
      setStatus("error");
      checkHealth();
    }
  };

  const handleAddMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    const nameErr = validateFullName(inviteName);
    const emailErr = validateEmail(cleanEmail);
    const titleErr = validateTitle(inviteTitle);
    const pwErr = validateStrongPassword(invitePassword);

    if (nameErr || emailErr || titleErr || pwErr) {
      setTeamMsg("");
      setTeamError(nameErr || emailErr || titleErr || pwErr || "");
      return;
    }
    if (accounts.some((a) => a.email.toLowerCase() === cleanEmail)) {
      setTeamMsg("");
      setTeamError("A member with this email already exists.");
      return;
    }
    const created: UserAccount = {
      id: `acc-${Date.now()}`,
      name: inviteName.trim(),
      email: cleanEmail,
      password: invitePassword,
      role: inviteRole,
      title: inviteTitle.trim(),
      createdAt: new Date().toISOString().slice(0, 10),
    };
    onUpdateAccounts([...accounts, created]);
    setInviteName("");
    setInviteEmail("");
    setInvitePassword("");
    setTeamError("");
    setTeamMsg(`Added ${created.name} (${created.role}).`);
    addNotification("Team updated", `Added ${created.name} as ${created.role}`);
  };

  const toggleMemberRole = async (id: string) => {
    if (id === currentUser.id) return;
    const target = accounts.find((a) => a.id === id);
    if (!target) return;
    const nextRole: Role = target.role === "admin" ? "researcher" : "admin";
    onUpdateAccounts(
      accounts.map((acc) =>
        acc.id === id ? { ...acc, role: nextRole } : acc,
      ),
    );
    if (supabase) {
      await supabase
        .from("profiles")
        .update({ role: nextRole })
        .eq("id", id);
    }
  };

  const removeMember = async (id: string) => {
    if (id === currentUser.id) return;
    onUpdateAccounts(accounts.filter((acc) => acc.id !== id));
    if (supabase) {
      await supabase.from("profiles").delete().eq("id", id);
    }
  };

  const saveProfileSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = UpdateProfileSchema.safeParse({
      name: profileName,
      title: profileTitle,
    });
    if (!parsed.success) {
      setSettingsMsg("");
      setSettingsError(formatZodError(parsed.error));
      return;
    }
    setSettingsError("");
    const err = await onUpdateProfile(profileName.trim(), profileTitle.trim());
    if (err) {
      setSettingsMsg("");
      setSettingsError(err);
      return;
    }
    setSettingsMsg("Profile preferences saved.");
    addNotification("Settings updated", "Your profile details were updated.");
  };

  const handlePasswordUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const pwErr = validateStrongPassword(newPassword);
    if (pwErr) {
      setPwMsg("");
      setPwError(pwErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwMsg("");
      setPwError("Passwords do not match.");
      return;
    }
    const err = await onChangePassword(newPassword);
    if (err) {
      setPwMsg("");
      setPwError(err);
      return;
    }
    setPwError("");
    setPwMsg("Password updated successfully.");
    setNewPassword("");
    setConfirmNewPassword("");
  };

  const clearHistory = async () => {
    setHistory([]);
    if (supabase) {
      await supabase
        .from("analysis_history")
        .delete()
        .eq("user_id", currentUser.id);
    } else {
      localStorage.removeItem(HISTORY_KEY);
    }
  };

  const unreadCount = notifications.filter((n) => n.unread).length;

  const pageTitles: Record<NavSection, string> = {
    analysis: "New image analysis",
    history: "Analysis history",
    team: "Team access",
    settings: "Workspace settings",
  };

  const selectNav = (section: NavSection) => {
    setActiveNav(section);
    setMobileNavOpen(false);
  };

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      {mobileNavOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="brand">
          <BrandMark />
          <div>
            <strong>BLOOD LENSE</strong>
            <span>AI PROJECT</span>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav aria-label="Primary navigation">
          <span className="nav-label">WORKSPACE</span>
          <button
            type="button"
            className={`nav-item ${activeNav === "analysis" ? "active" : ""}`}
            onClick={() => selectNav("analysis")}
          >
            <Icon>
              <path d="M12 2v20M2 12h20" />
              <path d="M5.6 5.6 18.4 18.4M18.4 5.6 5.6 18.4" opacity=".5" />
              <circle cx="12" cy="12" r="8" />
            </Icon>
            New analysis
          </button>
          <button
            type="button"
            className={`nav-item ${activeNav === "history" ? "active" : ""}`}
            onClick={() => selectNav("history")}
          >
            <Icon>
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5M12 7v5l3 2" />
            </Icon>
            Analysis history
          </button>

          <span className="nav-label nav-label-spaced">MANAGE</span>
          {currentUser.role === "admin" && (
            <button
              type="button"
              className={`nav-item ${activeNav === "team" ? "active" : ""}`}
              onClick={() => selectNav("team")}
            >
              <Icon>
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8" />
                <path d="M17 11a3 3 0 1 0 0-6M22 21v-2a4 4 0 0 0-3-3.9" />
              </Icon>
              Team access
            </button>
          )}
          <button
            type="button"
            className={`nav-item ${activeNav === "settings" ? "active" : ""}`}
            onClick={() => selectNav("settings")}
          >
            <Icon>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
            </Icon>
            Settings
          </button>
        </nav>

        <div className="sidebar-foot">
          <div className="security-line">
            <span className={`pulse ${healthOnline ? "online" : "offline"}`} />
            Systems operational
          </div>
          <div className="user-card-wrap">
            {profileMenuOpen && (
              <div className="profile-popover">
                <div className="profile-popover-head">
                  <strong>{currentUser.name}</strong>
                  <span className="role-badge">{currentUser.role}</span>
                </div>
                <small>{currentUser.email}</small>
                <button
                  type="button"
                  className="signout-btn"
                  onClick={onLogout}
                >
                  Sign out
                </button>
              </div>
            )}
            <div className="user-card">
              <div className="avatar">{getInitials(currentUser.name)}</div>
              <div>
                <strong>{currentUser.name}</strong>
                <span>
                  {currentUser.role === "admin" ? "Admin · " : ""}
                  {currentUser.title}
                </span>
              </div>
              <button
                type="button"
                aria-label="Open profile menu"
                onClick={() => setProfileMenuOpen((v) => !v)}
              >
                •••
              </button>
            </div>
          </div>
        </div>
      </aside>

      <section className="workspace" id="analysis">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
            >
              <Icon>
                <path d="M4 7h16M4 12h16M4 17h16" />
              </Icon>
            </button>
            <div>
              <span className="eyebrow">BLOOD LENSE AI</span>
              <h1>{pageTitles[activeNav]}</h1>
            </div>
          </div>
          <div className="top-actions">
            <div className="notif-wrap">
              <button
                type="button"
                className="icon-button"
                aria-label="Notifications"
                onClick={() => {
                  setNotificationsOpen((v) => !v);
                  setNotifications((prev) =>
                    prev.map((n) => ({ ...n, unread: false })),
                  );
                }}
              >
                <Icon>
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                </Icon>
                {unreadCount > 0 && <span className="notification-dot" />}
              </button>
              {notificationsOpen && (
                <div className="notif-popover">
                  <div className="notif-header">
                    <strong>Notifications</strong>
                    <button
                      type="button"
                      onClick={() => setNotifications([])}
                    >
                      Clear
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="notif-empty">No recent notifications.</p>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className="notif-item">
                        <strong>{n.title}</strong>
                        <span>{n.detail}</span>
                        <small>{n.time}</small>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="help-button"
              onClick={() => setHelpOpen(true)}
            >
              <Icon size={18}>
                <circle cx="12" cy="12" r="9" />
                <path d="M9.5 9a2.6 2.6 0 1 1 3.8 2.3c-.8.4-1.3.9-1.3 1.7M12 17h.01" />
              </Icon>
              Help
            </button>
          </div>
        </header>

        {activeNav === "analysis" && (
          <>
            <div className="intro">
              <div>
                <span className="section-kicker">AI-POWERED HEMATOLOGY</span>
                <h2>
                  Upload a blood sample.
                  <br />
                  See what others might miss.
                </h2>
              </div>
              <p>
                Analyze microscopy imagery across detection, morphology,
                segmentation, classification, and clinical question answering.
              </p>
            </div>

            <div className="workflow-grid">
              <section className="panel upload-panel">
                <div className="panel-heading">
                  <div className="step-number">01</div>
                  <div>
                    <h3>Upload microscopy image</h3>
                    <p>Use a clear image at 100× magnification</p>
                  </div>
                  {preview && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={removeFile}
                    >
                      Remove
                    </button>
                  )}
                </div>

                <input
                  ref={fileInput}
                  className="file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/tiff,.tif,.tiff"
                  onChange={handleFile}
                />
                <div
                  className={`dropzone ${isDragging ? "dragging" : ""} ${preview ? "has-image" : ""}`}
                  onClick={() => !preview && fileInput.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (
                      (event.key === "Enter" || event.key === " ") &&
                      !preview
                    ) {
                      fileInput.current?.click();
                    }
                  }}
                >
                  {preview ? (
                    <>
                      <img
                        src={preview}
                        alt="Uploaded blood microscopy sample"
                      />
                      <div className="image-meta">
                        <span className="file-status">
                          <Icon size={16}>
                            <path d="m5 12 4 4L19 6" />
                          </Icon>
                        </span>
                        <div>
                          <strong>{fileName}</strong>
                          <span>Ready for analysis</span>
                        </div>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            fileInput.current?.click();
                          }}
                        >
                          Replace
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="drop-content">
                      <div className="upload-icon">
                        <Icon size={29}>
                          <path d="M12 16V4M7 9l5-5 5 5M5 14v5h14v-5" />
                        </Icon>
                      </div>
                      <h4>Drop your image here</h4>
                      <p>
                        or <span>browse your files</span>
                      </p>
                      <small>PNG, JPG or TIFF · Maximum 25 MB</small>
                    </div>
                  )}
                </div>

                {uploadError && (
                  <div className="upload-error">{uploadError}</div>
                )}

                <div className="privacy-note">
                  <Icon size={16}>
                    <rect x="5" y="10" width="14" height="11" rx="2" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                  </Icon>
                  Your image is encrypted and never used to train our models.
                </div>
              </section>

              <section className="panel output-panel">
                <div className="panel-heading">
                  <div className="step-number">03</div>
                  <div>
                    <h3>Prediction output</h3>
                    <p>Results appear after inference</p>
                  </div>
                  {status === "done" && (
                    <span className="complete-badge">COMPLETE</span>
                  )}
                </div>

                <div className={`result-view ${status}`}>
                  {status === "idle" && (
                    <div className="empty-state">
                      <div className="scan-symbol">
                        <span />
                        <span />
                        <span />
                        <span />
                        <Icon size={32}>
                          <circle cx="12" cy="12" r="5" />
                          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                        </Icon>
                      </div>
                      <h4>Awaiting sample</h4>
                      <p>
                        Upload an image and select an analysis task to begin.
                      </p>
                    </div>
                  )}

                  {status === "running" && (
                    <div className="processing-state">
                      {preview && <img src={preview} alt="" />}
                      <div className="scan-line" />
                      <div className="processing-copy">
                        <span className="loader" />
                        <div>
                          <strong>Analyzing cell morphology</strong>
                          <small>Running multimodal inference...</small>
                        </div>
                      </div>
                    </div>
                  )}

                  {status === "error" && (
                    <div className="empty-state error-state">
                      <h4>Inference unavailable</h4>
                      <p>{errorMessage}</p>
                    </div>
                  )}

                  {status === "done" && (
                    <div className="completed-result">
                      <div
                        className="result-image clickable"
                        onClick={() => resultImage && setExpandedImage(resultImage)}
                        title="Click to zoom full-size"
                      >
                        {resultImage && (
                          <>
                            <img
                              src={resultImage}
                              alt="Analyzed blood microscopy sample"
                            />
                            <span className="zoom-hint">Click to zoom</span>
                          </>
                        )}
                      </div>
                      <div className="answer-box">
                        <span>MODEL OUTPUT ({task.toUpperCase()})</span>
                        <p>{answerText}</p>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className="panel task-panel">
                <div className="panel-heading compact">
                  <div className="step-number">02</div>
                  <div>
                    <h3>Select analysis task</h3>
                    <p>Choose what you want Blood Lense to examine</p>
                  </div>
                </div>
                <div className="task-grid">
                  {tasks.map((item) => (
                    <button
                      type="button"
                      key={item.name}
                      className={`task-option ${task === item.name ? "selected" : ""}`}
                      onClick={() => {
                        setTask(item.name);
                        setPromptError("");
                        setStatus("idle");
                      }}
                    >
                      <span>{item.short}</span>
                      {item.name}
                      <Icon size={17} className="task-check">
                        <path d="m4 9 3 3 6-7" />
                      </Icon>
                    </button>
                  ))}
                </div>

                <label className="prompt-field">
                  <span>
                    Clinical prompt
                    <small>{promptRequired ? "REQUIRED" : "OPTIONAL"}</small>
                  </span>
                  <div>
                    <Icon size={19}>
                      <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />
                    </Icon>
                    <input
                      value={prompt}
                      maxLength={1000}
                      onChange={(event) => {
                        setPrompt(event.target.value);
                        setPromptError("");
                      }}
                      placeholder={
                        promptRequired
                          ? "Ask a question about this sample..."
                          : "Add context or a specific area of interest..."
                      }
                    />
                  </div>
                  {promptError && (
                    <small className="field-error">{promptError}</small>
                  )}
                </label>

                <button
                  type="button"
                  className="analyze-button"
                  disabled={
                    !preview ||
                    (promptRequired && prompt.trim().length < 3) ||
                    status === "running"
                  }
                  onClick={runAnalysis}
                >
                  {status === "running" ? (
                    <>
                      <span className="button-loader" />
                      Running inference
                    </>
                  ) : (
                    <>
                      Run analysis
                      <Icon size={20}>
                        <path d="M5 12h14M14 7l5 5-5 5" />
                      </Icon>
                    </>
                  )}
                </button>
              </section>
            </div>
          </>
        )}

        {activeNav === "history" && (
          <section className="section-page">
            <div className="section-header-row">
              <div>
                <span className="section-kicker">RECENT PREDICTIONS</span>
                <h2>Analysis history</h2>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={clearHistory}
                >
                  Clear history
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="panel empty-panel">
                <h4>No analyses recorded yet</h4>
                <p>
                  Run an image analysis in New analysis and results will appear
                  here.
                </p>
              </div>
            ) : (
              <div className="history-list">
                {history.map((item) => (
                  <article key={item.id} className="panel history-card">
                    <div className="history-meta">
                      <span className="task-badge">{item.task}</span>
                      <strong>{item.fileName}</strong>
                      <small>{item.timestamp}</small>
                      {item.prompt && (
                        <p className="history-prompt">Prompt: {item.prompt}</p>
                      )}
                      <p className="history-answer">{item.answer}</p>
                    </div>
                    {item.resultImage && (
                      <img
                        src={item.resultImage}
                        alt={item.fileName}
                        className="history-thumb"
                      />
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeNav === "team" && currentUser.role === "admin" && (
          <section className="section-page">
            <div className="section-header-row">
              <div>
                <span className="section-kicker">ADMINISTRATION</span>
                <h2>Team access</h2>
              </div>
            </div>

            <div className="team-grid">
              {!isSupabaseConfigured && (
                <form className="panel team-form" onSubmit={handleAddMember}>
                  <h3>Add team member</h3>
                  <label>
                    <span>Full name</span>
                    <input
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder="Dr. Bilal Ahmed"
                    />
                  </label>
                  <label>
                    <span>Work email</span>
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="bilal@gmail.com"
                    />
                  </label>
                  <label>
                    <span>Department / Title</span>
                    <input
                      value={inviteTitle}
                      onChange={(e) => setInviteTitle(e.target.value)}
                    />
                  </label>
                  <div className="team-form-row">
                    <label>
                      <span>Role</span>
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as Role)}
                      >
                        <option value="researcher">Researcher</option>
                        <option value="admin">Admin</option>
                      </select>
                    </label>
                    <label>
                      <span>Initial password</span>
                      <input
                        type="password"
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        placeholder="Strong password"
                      />
                    </label>
                  </div>
                  {teamError && <p className="login-error">{teamError}</p>}
                  {teamMsg && <p className="team-msg">{teamMsg}</p>}
                  <button type="submit" className="analyze-button">
                    Add member
                  </button>
                </form>
              )}

              <div className="panel team-list">
                <h3>Registered accounts ({accounts.length})</h3>
                {accounts.map((acc) => (
                  <div key={acc.id} className="member-row">
                    <div className="avatar">{getInitials(acc.name)}</div>
                    <div className="member-info">
                      <strong>{acc.name}</strong>
                      <span>
                        {acc.email} · {acc.title}
                      </span>
                    </div>
                    <span className={`role-badge ${acc.role}`}>{acc.role}</span>
                    {acc.id !== currentUser.id && (
                      <div className="member-actions">
                        <button
                          type="button"
                          className="danger-btn"
                          onClick={() => removeMember(acc.id)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeNav === "settings" && (
          <section className="section-page">
            <div className="section-header-row">
              <div>
                <span className="section-kicker">PREFERENCES</span>
                <h2>Workspace settings</h2>
              </div>
            </div>

            <div className="settings-grid">
              <form
                className="panel settings-panel"
                onSubmit={saveProfileSettings}
              >
                <h3>Account Profile</h3>
                <p className="settings-desc">
                  Manage your clinical workspace identity and session
                  preferences.
                </p>
                <label>
                  <span>Full name</span>
                  <input
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </label>
                <label>
                  <span>Department / Title</span>
                  <input
                    value={profileTitle}
                    onChange={(e) => setProfileTitle(e.target.value)}
                  />
                </label>
                <label>
                  <span>Work email</span>
                  <input value={currentUser.email} disabled />
                </label>
                {settingsError && (
                  <p className="login-error">{settingsError}</p>
                )}
                {settingsMsg && <p className="team-msg">{settingsMsg}</p>}
                <div className="settings-actions">
                  <button type="submit" className="analyze-button">
                    Save profile
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={onLogout}
                  >
                    Sign out
                  </button>
                </div>
              </form>

              <form
                className="panel settings-panel"
                onSubmit={handlePasswordUpdate}
              >
                <h3>Security & Password</h3>
                <p className="settings-desc">
                  Update your password to keep your clinical account secure.
                </p>
                <label>
                  <span>New password</span>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                  />
                </label>
                <label>
                  <span>Confirm new password</span>
                  <input
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Repeat new password"
                  />
                </label>
                <PasswordChecklist password={newPassword} />
                {pwError && <p className="login-error">{pwError}</p>}
                {pwMsg && <p className="team-msg">{pwMsg}</p>}
                <div className="settings-actions">
                  <button type="submit" className="analyze-button">
                    Update password
                  </button>
                </div>
              </form>
            </div>
          </section>
        )}

        <footer>
          <span>HIPAA-ready security</span>
          <i />
          <span>Encrypted analysis</span>
          <i />
          <span>Blood Lense AI v2.4</span>
          <strong>Built for clarity. Designed for care.</strong>
        </footer>
      </section>

      {expandedImage && (
        <div
          className="modal-backdrop"
          onClick={() => setExpandedImage(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Prediction Output — {task}</h3>
              <button type="button" onClick={() => setExpandedImage(null)}>
                ✕
              </button>
            </div>
            <img
              src={expandedImage}
              alt="Full-resolution prediction output"
              className="lightbox-img"
            />
            {answerText && <p className="lightbox-caption">{answerText}</p>}
          </div>
        </div>
      )}

      {helpOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setHelpOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Blood Lense AI Help</h3>
              <button type="button" onClick={() => setHelpOpen(false)}>
                ✕
              </button>
            </div>
            <ul>
              <li>
                <strong>Step 1 — Upload image:</strong> Drop or browse a PNG,
                JPG, or TIFF microscopy image at 100× magnification (max 25 MB).
              </li>
              <li>
                <strong>Step 2 — Select task:</strong> Choose Detection,
                Morphology, Segmentation, Classification, Masked Language
                Modeling, or Question Answering.
              </li>
              <li>
                <strong>Step 3 — Run analysis:</strong> View predicted cell
                insights and annotated imagery, automatically saved to Analysis
                history.
              </li>
            </ul>
          </div>
        </div>
      )}
    </main>
  );
}

export default function App() {
  const [accounts, setAccounts] = useState<UserAccount[]>(() => loadAccounts());
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() =>
    isSupabaseConfigured ? null : loadSession(loadAccounts()),
  );
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authBannerError, setAuthBannerError] = useState("");
  const [pendingReg, setPendingReg] = useState<{
    name: string;
    email: string;
    title: string;
    password: string;
    challengeToken?: string;
  } | null>(null);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.includes("error_description=")) {
      const params = new URLSearchParams(hash.slice(1));
      const desc = params.get("error_description");
      if (desc) {
        setAuthBannerError(desc.replace(/\+/g, " "));
      }
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const loadSupabaseProfileAndList = useCallback(async () => {
    if (!supabase) return;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      setCurrentUser(null);
      setAuthReady(true);
      return;
    }

    const user = session.user;
    if (!user.email_confirmed_at) {
      await supabase.auth.signOut();
      setCurrentUser(null);
      setAuthReady(true);
      return;
    }

    let { data: profile } = await supabase
      .from("profiles")
      .select("id, name, email, role, title, created_at")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile) {
      const resolvedRole: Role =
        (user.email || "").toLowerCase() === ADMIN_EMAIL
          ? "admin"
          : "researcher";
      const fallbackProfile = {
        id: user.id,
        name:
          (user.user_metadata?.name as string) ||
          user.email?.split("@")[0] ||
          "Researcher",
        email: user.email || "",
        role: resolvedRole,
        title:
          (user.user_metadata?.title as string) || "Clinical Researcher",
      };
      const { data: inserted } = await supabase
        .from("profiles")
        .upsert(fallbackProfile)
        .select()
        .single();
      profile = inserted;
    }

    if (profile) {
      const enforcedRole: Role =
        (profile.email || "").toLowerCase() === ADMIN_EMAIL
          ? "admin"
          : "researcher";
      if (profile.role !== enforcedRole) {
        await supabase
          .from("profiles")
          .update({ role: enforcedRole })
          .eq("id", profile.id);
      }
      const mapped: UserAccount = {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: enforcedRole,
        title: profile.title || "Clinical Researcher",
        createdAt: (profile.created_at || "").slice(0, 10),
      };
      setCurrentUser(mapped);

      if (mapped.role === "admin") {
        const { data: allProfiles } = await supabase
          .from("profiles")
          .select("id, name, email, role, title, created_at")
          .order("created_at", { ascending: true });
        if (allProfiles) {
          setAccounts(
            allProfiles.map((p) => ({
              id: p.id,
              name: p.name,
              email: p.email,
              role:
                (p.email || "").toLowerCase() === ADMIN_EMAIL
                  ? ("admin" as Role)
                  : ("researcher" as Role),
              title: p.title || "Clinical Researcher",
              createdAt: (p.created_at || "").slice(0, 10),
            })),
          );
        }
      }
    }
    setAuthReady(true);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    loadSupabaseProfileAndList();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setAuthMode("recovery");
        setCurrentUser(null);
        setAuthReady(true);
        return;
      }
      loadSupabaseProfileAndList();
    });
    return () => subscription.unsubscribe();
  }, [loadSupabaseProfileAndList]);

  const handleUpdateAccounts = (next: UserAccount[]) => {
    setAccounts(next);
    if (!isSupabaseConfigured) {
      saveAccounts(next);
    }
  };

  const handleLogin = async (
    email: string,
    password: string,
    remember: boolean,
  ): Promise<{ error: string | null; unverifiedEmail?: string }> => {
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        const msgLower = error.message.toLowerCase();
        if (msgLower.includes("email not confirmed")) {
          return {
            error:
              "Your email is not verified yet. Please check your inbox and verify your email before signing in.",
            unverifiedEmail: email,
          };
        }
        return { error: error.message };
      }
      if (data.user && !data.user.email_confirmed_at) {
        await supabase.auth.signOut();
        return {
          error:
            "Your email is not verified yet. Please verify your email before signing in.",
          unverifiedEmail: email,
        };
      }
      await loadSupabaseProfileAndList();
      return { error: null };
    }

    const matched = accounts.find(
      (acc) =>
        acc.email.toLowerCase() === email.toLowerCase() &&
        acc.password === password,
    );
    if (!matched) {
      return { error: "Invalid work email or password." };
    }
    saveSession(matched.email, remember);
    setCurrentUser(matched);
    return { error: null };
  };

  const handleSignUp = async (
    name: string,
    email: string,
    title: string,
    password: string,
    remember: boolean,
  ): Promise<{
    error: string | null;
    needsVerification?: boolean;
    verifiedEmail?: string;
  }> => {
    const parsed = RegisterUserSchema.safeParse({ name, email, title, password });
    if (!parsed.success) {
      return { error: formatZodError(parsed.error) };
    }

    if (supabase) {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json()) as {
        success?: boolean;
        challengeToken?: string;
        error?: string;
      };
      if (!res.ok || !json.success) {
        return {
          error: json.error || "Unable to send 6-digit verification code.",
        };
      }
      setPendingReg({
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        title: parsed.data.title,
        password: parsed.data.password,
        challengeToken: json.challengeToken,
      });
      return {
        error: null,
        needsVerification: true,
        verifiedEmail: parsed.data.email.toLowerCase(),
      };
    }

    if (accounts.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
      return { error: "An account with this work email already exists." };
    }
    const newAccount: UserAccount = {
      id: `acc-${Date.now()}`,
      name,
      email,
      password,
      role: "researcher",
      title,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const next = [...accounts, newAccount];
    handleUpdateAccounts(next);
    saveSession(newAccount.email, remember);
    setCurrentUser(newAccount);
    return { error: null };
  };

  const handleVerifyOtp = async (
    email: string,
    otp: string,
    remember: boolean,
  ): Promise<{ error: string | null }> => {
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        otp,
        challengeToken: pendingReg?.challengeToken || "local-dev",
        name: pendingReg?.name,
        title: pendingReg?.title,
        password: pendingReg?.password,
      }),
    });
    const json = (await res.json()) as {
      success?: boolean;
      createdByAdmin?: boolean;
      error?: string;
    };
    if (!res.ok || !json.success) {
      return {
        error: json.error || "Invalid or expired verification code.",
      };
    }

    if (supabase && pendingReg) {
      if (json.createdByAdmin) {
        const { error: loginErr } = await supabase.auth.signInWithPassword({
          email: pendingReg.email,
          password: pendingReg.password,
        });
        if (loginErr) return { error: loginErr.message };
        setPendingReg(null);
        await loadSupabaseProfileAndList();
        return { error: null };
      }

      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: pendingReg.email,
        password: pendingReg.password,
        options: {
          data: { name: pendingReg.name, title: pendingReg.title },
          emailRedirectTo: window.location.origin,
        },
      });
      if (signUpErr) {
        const msg = signUpErr.message.toLowerCase();
        if (msg.includes("rate limit")) {
          return {
            error:
              "OTP verified, but Supabase Confirm Email is still active and hit its 2/hr limit. Add SUPABASE_SERVICE_ROLE_KEY to .env or disable Confirm email in Supabase Authentication Providers so OTP handles verification.",
          };
        }
        return { error: signUpErr.message };
      }
      if (data.session) {
        setPendingReg(null);
        await loadSupabaseProfileAndList();
        return { error: null };
      }
      return {
        error:
          "OTP verified, and confirmation was requested. Please sign in after confirming or add SUPABASE_SERVICE_ROLE_KEY to .env.",
      };
    }

    if (pendingReg) {
      saveSession(pendingReg.email, remember);
    }
    return { error: null };
  };

  const handleResendVerification = async (
    email: string,
  ): Promise<string | null> => {
    if (!supabase) return null;
    if (pendingReg && pendingReg.email === email.toLowerCase()) {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pendingReg),
      });
      const json = (await res.json()) as {
        success?: boolean;
        challengeToken?: string;
        error?: string;
      };
      if (res.ok && json.success && json.challengeToken) {
        setPendingReg((prev) =>
          prev ? { ...prev, challengeToken: json.challengeToken } : prev,
        );
      }
      return res.ok && json.success
        ? null
        : json.error || "Failed to resend verification code.";
    }
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo: window.location.origin,
      },
    });
    if (!error) return null;
    if (error.message.toLowerCase().includes("rate limit")) {
      return "Too many verification emails sent recently. Please wait a few minutes before resending.";
    }
    return error.message;
  };

  const handleResetPassword = async (
    email: string,
    newPassword: string,
  ): Promise<{ error: string | null; info?: string }> => {
    if (supabase) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes("rate limit")) {
          return {
            error:
              "Email rate limit reached. Please wait a few minutes before requesting another reset email.",
          };
        }
        return { error: error.message };
      }
      return {
        error: null,
        info: "Password reset link sent to your email.",
      };
    }

    const idx = accounts.findIndex(
      (a) => a.email.toLowerCase() === email.toLowerCase(),
    );
    if (idx === -1) return { error: "No account found with that work email." };
    const next = accounts.map((a, i) =>
      i === idx ? { ...a, password: newPassword } : a,
    );
    handleUpdateAccounts(next);
    return { error: null, info: "Password updated. You can now sign in." };
  };

  const handleCompleteRecovery = async (
    newPassword: string,
  ): Promise<string | null> => {
    if (!supabase) return null;
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return error.message;
    setAuthMode("login");
    await loadSupabaseProfileAndList();
    return null;
  };

  const handleUpdateProfile = async (
    name: string,
    title: string,
  ): Promise<string | null> => {
    if (!currentUser) return "Not signed in.";
    const updated = { ...currentUser, name, title };
    if (supabase) {
      const { error } = await supabase
        .from("profiles")
        .update({ name, title })
        .eq("id", currentUser.id);
      if (error) return error.message;
      setCurrentUser(updated);
      return null;
    }
    setCurrentUser(updated);
    handleUpdateAccounts(
      accounts.map((a) => (a.id === currentUser.id ? updated : a)),
    );
    return null;
  };

  const handleChangePassword = async (
    newPassword: string,
  ): Promise<string | null> => {
    if (!currentUser) return "Not signed in.";
    if (supabase) {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (!error) return null;
    if (error.message.toLowerCase().includes("rate limit")) {
      return "Too many verification emails sent recently. Please wait a few minutes before resending.";
    }
    return error.message;
    }
    handleUpdateAccounts(
      accounts.map((a) =>
        a.id === currentUser.id ? { ...a, password: newPassword } : a,
      ),
    );
    return null;
  };

  const handleLogout = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    } else {
      saveSession(null, false);
    }
    setAuthMode("login");
    setCurrentUser(null);
  };

  if (!authReady) {
    return null;
  }

  return currentUser ? (
    <Workspace
      currentUser={currentUser}
      accounts={accounts}
      onUpdateAccounts={handleUpdateAccounts}
      onUpdateProfile={handleUpdateProfile}
      onChangePassword={handleChangePassword}
      onLogout={handleLogout}
    />
  ) : (
    <LoginPage
      initialMode={authMode}
      initialBannerError={authBannerError}
      onLogin={handleLogin}
      onSignUp={handleSignUp}
      onVerifyOtp={handleVerifyOtp}
      onResendVerification={handleResendVerification}
      onResetPassword={handleResetPassword}
      onCompleteRecovery={handleCompleteRecovery}
    />
  );
}
