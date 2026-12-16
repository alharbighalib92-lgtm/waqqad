import "server-only";
import { cookies } from "next/headers";
import { config } from "./config";
import { issueSessionToken, lookupSession, revokeSessionToken, SESSION_HOURS, type Portal } from "./session-core";

export type { Portal, SessionUser } from "./session-core";

const cookieName = (portal: Portal) => `fs_${portal}`;

export async function createSession(userId: string, portal: Portal) {
  const token = await issueSessionToken(userId, portal);
  (await cookies()).set(cookieName(portal), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config().appEnv === "production",
    path: "/",
    maxAge: SESSION_HOURS[portal] * 3600,
  });
}

export async function getSession(portal: Portal) {
  return lookupSession((await cookies()).get(cookieName(portal))?.value, portal);
}

export async function revokeSession(portal: Portal) {
  const jar = await cookies();
  const t = jar.get(cookieName(portal))?.value;
  if (t) await revokeSessionToken(t);
  jar.delete(cookieName(portal));
}
