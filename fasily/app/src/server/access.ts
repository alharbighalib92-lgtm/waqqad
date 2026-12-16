import "server-only";
import { notFound, redirect } from "next/navigation";
import { getSession, type Portal, type SessionUser } from "./session";
import { can, type Permission } from "./access-core";

export * from "./access-core";

const LOGIN: Record<Portal, string> = {
  customer: "/login",
  partner: "/partner/login",
  mufassal: "/mufassal/login",
  owner: "/owner/login",
};

/** The signed-in user of this portal, or a redirect to that portal's login. */
export async function requirePortal(portal: Portal): Promise<SessionUser> {
  const s = await getSession(portal);
  if (!s) redirect(LOGIN[portal]);
  return s.user;
}

/** Owner-portal user holding the permission; anyone else gets a 404 (no hint that the page exists). */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const s = await getSession("owner");
  if (!s || !(await can(s.user.id, permission))) notFound();
  return s.user;
}
