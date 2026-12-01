import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";

const BLOCKED_DOMAINS = new Set(["example.com", "example.org", "test.com"]);
const OTP_TTL_MS = 15 * 60 * 1000;

const RegisterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(80, "Full name must be 80 characters or fewer.")
    .regex(
      /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s.'-]*$/,
      "Full name may only contain letters, spaces, periods, hyphens, and apostrophes.",
    ),
  email: z
    .string()
    .trim()
    .min(1, "Work email is required.")
    .max(254, "Work email must be 254 characters or fewer.")
    .email("Enter a valid work email address.")
    .refine((val) => {
      const domain = val.toLowerCase().split("@")[1];
      return !domain || !BLOCKED_DOMAINS.has(domain);
    }, "Please use a valid hospital or personal email domain."),
  title: z
    .string()
    .trim()
    .min(2, "Department / Title must be at least 2 characters.")
    .max(80, "Department / Title must be 80 characters or fewer."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or fewer.")
    .refine((val) => val === val.trim(), "Password cannot start or end with spaces.")
    .refine((val) => /[A-Z]/.test(val), "Password must include one uppercase letter.")
    .refine((val) => /[a-z]/.test(val), "Password must include one lowercase letter.")
    .refine((val) => /[0-9]/.test(val), "Password must include one number.")
    .refine(
      (val) => /[^A-Za-z0-9\s]/.test(val),
      "Password must include one special character.",
    ),
});

function escapeHtml(input) {
  return String(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSigningSecret() {
  const secret =
    process.env.OTP_SIGNING_SECRET ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.SMTP_PASS;
  if (!secret) {
    throw new Error("OTP signing secret is not configured.");
  }
  return secret;
}

function signChallenge(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const parsed = RegisterSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid registration input.",
      });
    }

    const user = (process.env.GMAIL_USER || process.env.SMTP_USER || "").trim();
    const pass = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "")
      .trim()
      .replace(/\s+/g, "");

    if (!user || !pass) {
      return res.status(500).json({
        success: false,
        error: "Email service is not configured on the server.",
      });
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const cleanName = parsed.data.name.trim();
    const otp = crypto.randomInt(100000, 1000000).toString();
    const salt = crypto.randomBytes(16).toString("hex");
    const expiresAt = Date.now() + OTP_TTL_MS;
    const otpHash = crypto
      .createHash("sha256")
      .update(`${salt}:${cleanEmail}:${otp}:${expiresAt}`)
      .digest("hex");

    const challengeToken = signChallenge({
      email: cleanEmail,
      salt,
      expiresAt,
      otpHash,
    });

    const transporter = nodemailer.createTransport({
      service: "gmail",
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from: `"Blood Lense AI" <${user}>`,
      to: cleanEmail,
      subject: `${otp} is your Blood Lense AI verification code`,
      text: `Hello ${cleanName},\n\nYour Blood Lense AI 6-digit verification code is: ${otp}\n\nThis code expires in 15 minutes.`,
      html: `<!DOCTYPE html><html><body style="margin:0;padding:32px;background:#070a14;font-family:Arial,sans-serif;color:#eef1f7;"><div style="max-width:520px;margin:0 auto;background:#0f1523;border:1px solid #242d42;border-radius:16px;overflow:hidden;"><div style="background:linear-gradient(120deg,#7a0924,#2b0613);padding:24px;text-align:center;"><h1 style="margin:0;color:#fff;font-size:22px;">BLOOD LENSE AI</h1><p style="margin:6px 0 0;color:#ffb4c3;font-size:11px;letter-spacing:0.2em;">ACCOUNT VERIFICATION</p></div><div style="padding:28px;"><h2 style="margin:0 0 10px;color:#fff;font-size:18px;">Hello, ${escapeHtml(cleanName)}</h2><p style="color:#b2b9c7;font-size:14px;line-height:1.6;">Enter this 6-digit verification code to activate your Blood Lense AI account:</p><div style="background:#080c16;border:1px solid #ff3158;border-radius:12px;padding:18px;text-align:center;margin:20px 0;"><div style="font-family:monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:#fff;">${escapeHtml(otp)}</div><div style="font-size:11px;color:#828c9f;margin-top:8px;">Valid for 15 minutes</div></div></div></div></body></html>`,
    });

    return res.status(200).json({
      success: true,
      email: cleanEmail,
      challengeToken,
      message: `A 6-digit verification code was sent to ${cleanEmail}.`,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : "Failed to send verification code.",
    });
  }
}
