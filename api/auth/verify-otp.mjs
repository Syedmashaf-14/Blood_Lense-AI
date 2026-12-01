import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const VerifySchema = z.object({
  email: z.string().trim().email(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Verification code must be 6 digits."),
  challengeToken: z.string().min(10, "Missing verification challenge."),
  name: z.string().trim().min(2).max(80).optional(),
  title: z.string().trim().min(2).max(80).optional(),
  password: z.string().min(8).max(128).optional(),
});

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

function verifyChallenge(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const parsed = VerifySchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid verification payload.",
      });
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const challenge = verifyChallenge(parsed.data.challengeToken);
    if (!challenge || challenge.email !== cleanEmail) {
      return res.status(400).json({
        success: false,
        error: "Invalid verification session. Please request a new code.",
      });
    }

    if (Date.now() > Number(challenge.expiresAt)) {
      return res.status(410).json({
        success: false,
        error: "Verification code has expired. Please request a new code.",
      });
    }

    const expectedHash = crypto
      .createHash("sha256")
      .update(
        `${challenge.salt}:${cleanEmail}:${parsed.data.otp}:${challenge.expiresAt}`,
      )
      .digest("hex");

    const a = Buffer.from(expectedHash, "utf8");
    const b = Buffer.from(String(challenge.otpHash), "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({
        success: false,
        error: "Incorrect verification code. Please check your email and try again.",
      });
    }

    const supabaseUrl = (process.env.VITE_SUPABASE_URL || "").trim();
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    let createdByAdmin = false;

    if (supabaseUrl && serviceRoleKey && parsed.data.password) {
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error: createErr } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: {
          name: parsed.data.name || cleanEmail.split("@")[0],
          title: parsed.data.title || "Clinical Researcher",
        },
      });
      if (createErr) {
        return res.status(400).json({
          success: false,
          error: createErr.message,
        });
      }
      createdByAdmin = true;
    }

    return res.status(200).json({
      success: true,
      createdByAdmin,
      message: "Email verified successfully.",
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : "Failed to verify code.",
    });
  }
}
