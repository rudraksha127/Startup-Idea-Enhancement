import bcrypt from "bcryptjs";
import { UsersRepository } from "../../repositories/users.repository.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { UserRecord } from "../../infrastructure/persistence/zoho-catalyst/catalyst.types.js";
import { HttpError } from "../../common/http-error.js";
import { normalizeRole } from "../../middleware/require-role.js";

/** Only owners may grant the owner level; admins may grant admin or member levels. */
function assertCanAssign(callerRole: string | undefined, targetRole: string) {
  if (normalizeRole(targetRole) === "owner" && normalizeRole(callerRole) !== "owner") {
    throw new HttpError(403, "Only an owner can grant the owner role", "FORBIDDEN");
  }
}

export class TeamsService {
  /**
   * Retrieves all team members belonging strictly to the tenant's organization boundary.
   */
  static async listMembers(orgId: string) {
    const users = await UsersRepository.findByOrg(orgId);
    return users.map((u) => ({
      id: u.userId,
      name: u.name,
      email: u.email,
      role: u.role,
      // Two-factor authentication is not implemented; never report it as enabled.
      twoFactor: false,
      status: "Active",
      createdAt: u.createdAt,
    }));
  }

  /**
   * Invites a new team member to collaborate within the tenant organization boundary.
   */
  static async inviteMember(
    orgId: string,
    data: { name: string; email: string; role?: string },
    callerRole?: string
  ) {
    if (!data.email || !data.name) {
      throw new Error("Name and email are required to invite a team member");
    }

    const org = await OrganizationsRepository.findById(orgId);
    if (!org) {
      throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
    }

    const assignedRole = data.role || "Operator";
    assertCanAssign(callerRole, assignedRole);

    // Check for existing user with this email in the organization
    const existing = await UsersRepository.findByEmail(data.email.toLowerCase());
    if (existing && existing.organizationId === orgId) {
      throw new Error(`User with email "${data.email}" is already a member of this organization`);
    }

    const tempPasswordHash = await bcrypt.hash(`InvitedUser_${Date.now()}_Secret!`, 10);
    const userId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const newUser = await UsersRepository.create({
      userId,
      name: data.name,
      email: data.email.toLowerCase(),
      passwordHash: tempPasswordHash,
      role: assignedRole,
      organizationId: orgId,
    });

    return {
      id: newUser.userId,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      twoFactor: false,
      status: "Invited",
      organizationId: orgId,
      invitationToken: "inv_tok_" + Date.now().toString(36),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: newUser.createdAt,
    };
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
    if (!updated) {
      throw new Error("Team member not found or access denied");
    }

    return {
      id: updated.userId,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      updatedAt: new Date().toISOString(),
    };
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
