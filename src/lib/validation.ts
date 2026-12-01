import { z } from "zod";

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/tiff",
]);

const ALLOWED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".tif", ".tiff"];
const BLOCKED_DOMAINS = new Set(["example.com", "example.org", "test.com"]);

export interface PasswordCheck {
  id: string;
  label: string;
  passed: boolean;
}

export const EmailSchema = z
  .string()
  .trim()
  .min(1, "Work email is required.")
  .max(254, "Work email must be 254 characters or fewer.")
  .email("Enter a valid work email address (e.g. name@hospital.org).")
  .refine((val) => {
    const domain = val.toLowerCase().split("@")[1];
    return !domain || !BLOCKED_DOMAINS.has(domain);
  }, "Please use a valid hospital or personal email domain.");

export const FullNameSchema = z
  .string()
  .trim()
  .min(2, "Full name must be at least 2 characters.")
  .max(80, "Full name must be 80 characters or fewer.")
  .regex(
    /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s.'-]*$/,
    "Full name may only contain letters, spaces, periods, hyphens, and apostrophes.",
  );

export const TitleSchema = z
  .string()
  .trim()
  .min(2, "Department / Title must be at least 2 characters.")
  .max(80, "Department / Title must be 80 characters or fewer.");

export const StrongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be 128 characters or fewer.")
  .refine((val) => val === val.trim(), "Password cannot start or end with spaces.")
  .refine((val) => /[A-Z]/.test(val), "Password must include one uppercase letter (A-Z).")
  .refine((val) => /[a-z]/.test(val), "Password must include one lowercase letter (a-z).")
  .refine((val) => /[0-9]/.test(val), "Password must include one number (0-9).")
  .refine(
    (val) => /[^A-Za-z0-9\s]/.test(val),
    "Password must include one special character (!@#$...).",
  );

export const RegisterUserSchema = z.object({
  name: FullNameSchema,
  email: EmailSchema,
  title: TitleSchema,
  password: StrongPasswordSchema,
});

export const LoginUserSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, "Password is required."),
});

export const VerifyOtpSchema = z.object({
  email: EmailSchema,
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Verification code must be 6 digits."),
});

export const UpdateProfileSchema = z.object({
  name: FullNameSchema,
  title: TitleSchema,
});

export function formatZodError(error: z.ZodError): string {
  return error.issues[0]?.message || "Invalid input.";
}

export function validateEmail(raw: string): string | null {
  const res = EmailSchema.safeParse(raw);
  return res.success ? null : formatZodError(res.error);
}

export function validateFullName(raw: string): string | null {
  const res = FullNameSchema.safeParse(raw);
  return res.success ? null : formatZodError(res.error);
}

export function validateTitle(raw: string): string | null {
  const res = TitleSchema.safeParse(raw);
  return res.success ? null : formatZodError(res.error);
}

export function getPasswordChecks(password: string): PasswordCheck[] {
  return [
    {
      id: "length",
      label: "At least 8 characters",
      passed: password.length >= 8,
    },
    {
      id: "upper",
      label: "One uppercase letter (A-Z)",
      passed: /[A-Z]/.test(password),
    },
    {
      id: "lower",
      label: "One lowercase letter (a-z)",
      passed: /[a-z]/.test(password),
    },
    {
      id: "number",
      label: "One number (0-9)",
      passed: /[0-9]/.test(password),
    },
    {
      id: "special",
      label: "One special character (!@#$...)",
      passed: /[^A-Za-z0-9\s]/.test(password),
    },
  ];
}

export function validateStrongPassword(password: string): string | null {
  const res = StrongPasswordSchema.safeParse(password);
  return res.success ? null : formatZodError(res.error);
}

export function validateUploadFile(file: File): string | null {
  const nameLower = file.name.toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) =>
    nameLower.endsWith(ext),
  );
  const hasAllowedMime = file.type
    ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase())
    : false;

  if (!hasAllowedMime && !hasAllowedExt) {
    return "Unsupported file format. Please upload a PNG, JPG, or TIFF image.";
  }
  if (file.size === 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "File exceeds the 25 MB maximum size limit.";
  }
  return null;
}

export function validatePrompt(raw: string, required: boolean): string | null {
  const prompt = raw.trim();
  if (required && prompt.length < 3) {
    return "Clinical prompt is required for this task (at least 3 characters).";
  }
  if (prompt.length > 1000) {
    return "Clinical prompt must be 1000 characters or fewer.";
  }
  return null;
}
