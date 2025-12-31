import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth/server";

export type EffectiveSessionEmail = {
  email: string | null;
  source: "auth" | "cookie" | "dev" | "none";
  usedDevFallback: boolean;
};

function parseEmailFromSessionCookie(sessionValue: string | undefined | null): string | null {
  if (!sessionValue) return null;
  const [first] = sessionValue.split("|");
  const email = (first ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) return null;
  return email;
}

export async function resolveEffectiveSessionEmail(): Promise<EffectiveSessionEmail> {
  const user = await getCurrentUser({ includeInactive: true });
  if (user?.email) {
    return { email: user.email.toLowerCase(), source: "auth", usedDevFallback: false };
  }

  const jar = await cookies();
  const cookieEmail = parseEmailFromSessionCookie(jar.get("session")?.value);
  if (cookieEmail) {
    return { email: cookieEmail, source: "cookie", usedDevFallback: false };
  }

  const isProd = process.env.NODE_ENV === "production";
  const devEmailRaw =
    process.env.NEXT_PUBLIC_DEV_SESSION_EMAIL ||
    process.env.DEV_SESSION_EMAIL ||
    "";
  const devEmail = devEmailRaw.trim().toLowerCase();

  if (!isProd && devEmail) {
    return { email: devEmail, source: "dev", usedDevFallback: true };
  }

  return { email: null, source: "none", usedDevFallback: false };
}
