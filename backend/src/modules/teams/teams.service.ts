import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { UsersRepository } from "../../repositories/users.repository.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { UserRecord } from "../../infrastructure/persistence/records.js";
import { HttpError } from "../../common/http-error.js";
import { normalizeRole } from "../../middleware/require-role.js";

/** Only owners may grant the owner level; admins may grant admin or member levels. */
function assertCanAssign(callerRole: string | undefined, targetRole: string) {
  if (normalizeRole(targetRole) === "owner" && normalizeRole(callerRole) !== "owner") {
    throw new HttpError(403, "Only an owner can grant the owner role", "FORBIDDEN");
  }
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** A fresh one-time token: only its hash is stored; the raw token goes into the link once. */
function newInvite() {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString() };
}

const toMember = (u: UserRecord) => ({
  id: u.userId,
  name: u.name,
  email: u.email,
  role: u.role,
  // Two-factor authentication is not implemented; never report it as enabled.
  twoFactor: false,
  status: u.status === "invited" ? "Invited" : "Active",
  inviteExpiresAt: u.status === "invited" ? u.inviteExpiresAt ?? null : null,
  createdAt: u.createdAt,
});

export class TeamsService {
  /** Members of this organization only, with their real status. */
  static async listMembers(orgId: string) {
    const users = await UsersRepository.findByOrg(orgId);
    return users.map(toMember);
  }

  /**
   * Invites someone without sending anything: the member is stored as "Invited" with the hash
   * of a one-time token, and the raw token is returned once so the admin can share the link.
   * Nobody can sign in as an invited member until the invitation is accepted.
   */
  static async inviteMember(orgId: string, data: { name: string; email: string; role: string }, callerRole?: string) {
    const org = await OrganizationsRepository.findById(orgId);
    if (!org) throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
    assertCanAssign(callerRole, data.role);

    const email = data.email.trim().toLowerCase();
    const existing = await UsersRepository.findByEmail(email);
    if (existing) {
      throw new HttpError(
        409,
        existing.organizationId === orgId ? "This person is already a member" : "This email already has an AgencyOS account",
        "EMAIL_IN_USE"
      );
    }

    const invite = newInvite();
    // A random, never-shared password hash: the account has no usable password until accepted.
    const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
    const user = await UsersRepository.create({
      userId: newId("usr"),
      organizationId: orgId,
      name: data.name.trim(),
      email,
      passwordHash: unusableHash,
      role: data.role,
      status: "invited",
      inviteTokenHash: invite.hash,
      inviteExpiresAt: invite.expiresAt,
    });
    return { ...toMember(user), inviteToken: invite.token };
  }

  /** Issues a new link for a pending invitation (the old link stops working). */
  static async renewInvite(memberId: string, orgId: string) {
    const user = await UsersRepository.findById(memberId);
    if (!user || user.organizationId !== orgId) throw new HttpError(404, "Team member not found", "NOT_FOUND");
    if (user.status !== "invited") throw new HttpError(409, "This member has already joined", "ALREADY_ACTIVE");
    const invite = newInvite();
    const updated = await UsersRepository.updateInOrg(user.userId, orgId, { inviteTokenHash: invite.hash, inviteExpiresAt: invite.expiresAt });
    if (!updated) throw new HttpError(404, "Team member not found", "NOT_FOUND");
    return { ...toMember(updated), inviteToken: invite.token };
  }

  /** What the invitee sees before accepting. Unknown, used and expired links look the same. */
  static async describeInvite(token: string) {
    const user = await UsersRepository.findByInviteHash(hashToken(token));
    if (!user || !user.inviteExpiresAt || Date.parse(user.inviteExpiresAt) < Date.now()) {
      throw new HttpError(404, "This invitation link is invalid or has expired", "INVITE_INVALID");
    }
    const org = await OrganizationsRepository.findById(user.organizationId);
    return { name: user.name, email: user.email, role: user.role, organizationName: org?.name ?? "", expiresAt: user.inviteExpiresAt };
  }

  /** Sets the invitee's password, activates the account and burns the token in one conditional update. */
  static async acceptInvite(token: string, password: string) {
    const db = await getDb();
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query<{ email: string }>(
      `update public.users
          set password_hash = $2, status = 'active', invite_token_hash = null, invite_expires_at = null, updated_at = now()
        where invite_token_hash = $1 and status = 'invited' and invite_expires_at > now()
        returning email`,
      [hashToken(token), hash]
    );
    if (!rows[0]) throw new HttpError(404, "This invitation link is invalid or has expired", "INVITE_INVALID");
    return { email: rows[0].email };
  }

  /**
   * Updates an existing team member's role within the organization tenant boundary.
   */
  static async updateMemberRole(memberId: string, orgId: string, role: string, callerRole?: string) {
    const user = await UsersRepository.findById(memberId);
    if (!user || user.organizationId !== orgId) {
      throw new HttpError(404, "Team member not found", "NOT_FOUND");
    }
    // Only an owner may change an owner's role or grant ownership.
    if (normalizeRole(user.role) === "owner" && normalizeRole(callerRole) !== "owner") {
      throw new HttpError(403, "Only an owner can change an owner's role", "FORBIDDEN");
    }
    assertCanAssign(callerRole, role);
    if (normalizeRole(user.role) === "owner" && normalizeRole(role) !== "owner") {
      const owners = (await UsersRepository.findByOrg(orgId)).filter((u) => normalizeRole(u.role) === "owner");
      if (owners.length <= 1) {
        throw new HttpError(409, "The organization must keep at least one owner", "LAST_OWNER");
      }
    }

    const updated = await UsersRepository.updateInOrg(user.userId, orgId, { role });
    if (!updated) throw new HttpError(404, "Team member not found", "NOT_FOUND");
    return toMember(updated);
  }

  /**
   * Removes a team member from the organization tenant boundary.
   */
  static async removeMember(memberId: string, orgId: string, callerRole?: string) {
    const user = await UsersRepository.findById(memberId);
    if (!user || user.organizationId !== orgId) {
      throw new HttpError(404, "Team member not found", "NOT_FOUND");
    }

    // Owners (any casing: "owner", "Founder") can never be removed this way.
    if (normalizeRole(user.role) === "owner") {
      throw new HttpError(403, "Cannot remove an organization owner", "FORBIDDEN");
    }
    // Admins cannot remove other admins; only an owner can.
    if (normalizeRole(user.role) === "admin" && normalizeRole(callerRole) !== "owner") {
      throw new HttpError(403, "Only an owner can remove an admin", "FORBIDDEN");
    }

    await UsersRepository.deleteInOrg(user.userId, orgId);
    return { success: true, removedId: memberId, email: user.email };
  }
}
