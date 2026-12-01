import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import nodemailer, { type Transporter } from "nodemailer";
import { createClient } from "@supabase/supabase-js";
import type { Plugin } from "vite";
import {
  RegisterUserSchema,
  VerifyOtpSchema,
  formatZodError,
} from "../src/lib/validation";

interface PendingOtpRecord {
  otp: string;
  name: string;
  email: string;
  title: string;
  password: string;
  attempts: number;
  expiresAt: number;
  lastSentAt: number;
}

const MAX_OTP_ATTEMPTS = 5;
const OTP_TTL_MS = 15 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 8;

const pendingOtps = new Map<string, PendingOtpRecord>();
const sendBuckets = new Map<string, { count: number; resetAt: number }>();

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) {
      throw new Error("Payload too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function checkSendRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = sendBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    sendBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true };
  }
  if (bucket.count >= MAX_SENDS_PER_WINDOW) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true };
}

function createGmailTransporter(env: Record<string, string>): Transporter | null {
  const user = (env.GMAIL_USER || env.SMTP_USER || "").trim();
  const pass = (env.GMAIL_APP_PASSWORD || env.SMTP_PASS || "")
    .trim()
    .replace(/\s+/g, "");
  if (!user || !pass) return null;

  return nodemailer.createTransport({
    service: "gmail",
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
}

function buildOtpHtml(name: string, otp: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Blood Lense AI Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#070a14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#eef1f7;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070a14;padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:520px;background-color:#0f1523;border:1px solid #242d42;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(120deg,#7a0924,#2b0613);padding:28px 24px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:22px;letter-spacing:0.04em;">BLOOD LENSE AI</h1>
              <p style="margin:6px 0 0;color:#ffb4c3;font-size:11px;letter-spacing:0.22em;text-transform:uppercase;">Clinical Workspace Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px;">
              <h2 style="margin:0 0 10px;font-size:18px;color:#ffffff;">Hello, ${escapeHtml(name)}</h2>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#b2b9c7;">
                Use the 6-digit verification code below to verify your email address and activate your Blood Lense AI account:
              </p>
              <div style="background-color:#080c16;border:1px solid #ff3158;border-radius:12px;padding:20px 16px;text-align:center;margin:20px 0;">
                <span style="display:block;font-size:10px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;color:#ff6e87;margin-bottom:8px;">
                  6-Digit Verification Code
                </span>
                <div style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:#ffffff;padding-left:10px;">
                  ${escapeHtml(otp)}
                </div>
                <span style="display:block;font-size:11px;color:#828c9f;margin-top:8px;">
                  Valid for 15 minutes
                </span>
              </div>
              <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#828c9f;">
                If you did not request this account, you can safely ignore this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function bloodLenseOtpAuthPlugin(env: Record<string, string>): Plugin {
  return {
    name: "blood-lense-otp-auth",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathOnly = req.url?.split("?")[0];
        if (
          req.method !== "POST" ||
          (pathOnly !== "/api/auth/send-otp" &&
            pathOnly !== "/api/auth/verify-otp")
        ) {
          return next();
        }

        const clientIp =
          (req.headers["x-forwarded-for"] as string | undefined)
            ?.split(",")[0]
            ?.trim() ||
          req.socket.remoteAddress ||
          "local";

        try {
          const body = await readJsonBody(req);

          if (pathOnly === "/api/auth/send-otp") {
            const parsed = RegisterUserSchema.safeParse(body);
            if (!parsed.success) {
              return sendJson(res, 400, {
                success: false,
                error: formatZodError(parsed.error),
              });
            }

            const cleanEmail = parsed.data.email.trim().toLowerCase();
            const rate = checkSendRateLimit(`${clientIp}:${cleanEmail}`);
            if (!rate.allowed) {
              return sendJson(res, 429, {
                success: false,
                error: `Too many verification requests. Please wait ${rate.retryAfterSec} seconds and try again.`,
              });
            }

            const existing = pendingOtps.get(cleanEmail);
            if (existing && Date.now() - existing.lastSentAt < RESEND_COOLDOWN_MS) {
              const waitSec = Math.ceil(
                (RESEND_COOLDOWN_MS - (Date.now() - existing.lastSentAt)) / 1000,
              );
              return sendJson(res, 429, {
                success: false,
                error: `Please wait ${waitSec}s before requesting another code.`,
              });
            }

            const transporter = createGmailTransporter(env);
            if (!transporter) {
              return sendJson(res, 500, {
                success: false,
                error:
                  "Email service is not configured (GMAIL_USER / GMAIL_APP_PASSWORD missing in .env).",
              });
            }

            const otp = crypto.randomInt(100000, 1000000).toString();
            const cleanName = parsed.data.name.trim();
            const cleanTitle = parsed.data.title.trim();

            await transporter.sendMail({
              from: `"Blood Lense AI" <${env.GMAIL_USER.trim()}>`,
              to: cleanEmail,
              subject: `${otp} is your Blood Lense AI verification code`,
              text: `Hello ${cleanName},\n\nYour Blood Lense AI 6-digit verification code is: ${otp}\n\nThis code expires in 15 minutes.`,
              html: buildOtpHtml(cleanName, otp),
            });

            pendingOtps.set(cleanEmail, {
              otp,
              name: cleanName,
              email: cleanEmail,
              title: cleanTitle,
              password: parsed.data.password,
              attempts: 0,
              expiresAt: Date.now() + OTP_TTL_MS,
              lastSentAt: Date.now(),
            });

            return sendJson(res, 200, {
              success: true,
              message: `A 6-digit verification code was sent to ${cleanEmail}.`,
              email: cleanEmail,
              challengeToken: "local-dev",
            });
          }

          if (pathOnly === "/api/auth/verify-otp") {
            const parsed = VerifyOtpSchema.safeParse(body);
            if (!parsed.success) {
              return sendJson(res, 400, {
                success: false,
                error: formatZodError(parsed.error),
              });
            }

            const cleanEmail = parsed.data.email.trim().toLowerCase();
            const cleanOtp = parsed.data.otp.trim();
            const record = pendingOtps.get(cleanEmail);

            if (!record) {
              return sendJson(res, 404, {
                success: false,
                error:
                  "No pending verification found or the code has expired. Please request a new code.",
              });
            }

            if (Date.now() > record.expiresAt) {
              pendingOtps.delete(cleanEmail);
              return sendJson(res, 410, {
                success: false,
                error: "Verification code has expired. Please request a new code.",
              });
            }

            if (record.attempts >= MAX_OTP_ATTEMPTS) {
              pendingOtps.delete(cleanEmail);
              return sendJson(res, 429, {
                success: false,
                error:
                  "Too many incorrect verification attempts. Please request a new code.",
              });
            }

            const expectedBuf = Buffer.from(record.otp, "utf8");
            const actualBuf = Buffer.from(cleanOtp, "utf8");
            const isMatch =
              expectedBuf.length === actualBuf.length &&
              crypto.timingSafeEqual(expectedBuf, actualBuf);

            if (!isMatch) {
              record.attempts += 1;
              if (record.attempts >= MAX_OTP_ATTEMPTS) {
                pendingOtps.delete(cleanEmail);
                return sendJson(res, 429, {
                  success: false,
                  error:
                    "Too many incorrect verification attempts. Please request a new code.",
                });
              }
              return sendJson(res, 400, {
                success: false,
                error:
                  "Incorrect verification code. Please check your email and try again.",
              });
            }

            const supabaseUrl = (env.VITE_SUPABASE_URL || "").trim();
            const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
            let createdByAdmin = false;

            if (supabaseUrl && serviceRoleKey) {
              const adminClient = createClient(supabaseUrl, serviceRoleKey, {
                auth: { autoRefreshToken: false, persistSession: false },
              });
              const { error: createErr } =
                await adminClient.auth.admin.createUser({
                  email: record.email,
                  password: record.password,
                  email_confirm: true,
                  user_metadata: {
                    name: record.name,
                    title: record.title,
                  },
                });
              if (createErr) {
                return sendJson(res, 400, {
                  success: false,
                  error: createErr.message,
                });
              }
              createdByAdmin = true;
            }

            pendingOtps.delete(cleanEmail);

            return sendJson(res, 200, {
              success: true,
              createdByAdmin,
              message: "Email verified successfully.",
            });
          }
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Verification request failed.";
          return sendJson(res, 500, { success: false, error: msg });
        }
      });
    },
  };
}
