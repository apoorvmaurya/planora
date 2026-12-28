import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  LOCATIONIQ_KEY: z.string().min(1, "LOCATIONIQ_KEY is required"),
  NEXT_PUBLIC_APP_URL: z
    .string()
    .url("NEXT_PUBLIC_APP_URL must be a valid URL")
    .default("https://planora-plum-beta.vercel.app"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().min(1, "NEXT_PUBLIC_VAPID_PUBLIC_KEY is required"),
  VAPID_PRIVATE_KEY: z.string().min(1, "VAPID_PRIVATE_KEY is required"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
  GROQ_API_KEY: z.string().min(1).optional(),
});

let hasValidatedEnv = false;

export const validateEnv = () => {
  if (hasValidatedEnv) return;

  const parsed = envSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    LOCATIONIQ_KEY: process.env.LOCATIONIQ_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY || undefined,
  });

  if (!parsed.success) {
    console.error("❌ Environment validation failed:", parsed.error.format());
    throw new Error("Invalid or missing environment configuration. Please check your .env.local file.");
  }

  if (process.env.NODE_ENV === "production" && !parsed.data.GROQ_API_KEY) {
    console.warn("⚠️ GROQ_API_KEY is not set; AI endpoints will remain unavailable until configured.");
  }

  hasValidatedEnv = true;

  if (process.env.NODE_ENV === "development") {
    console.log("✅ Environment configuration successfully validated.");
  }
};
export type EnvSchema = z.infer<typeof envSchema>;
