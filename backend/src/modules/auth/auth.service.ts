import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { UsersRepository } from "../../repositories/users.repository.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { ENV } from "../../config/env.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";

export class AuthService {
  static async registerUser(data: {
    name: string;
    email: string;
    password: string;
    organizationName: string;
  }) {
    const existingUser = await UsersRepository.findByEmail(data.email.toLowerCase());
    if (existingUser) {
      throw new Error("ACCOUNT_EXISTS");
    }

    const orgSlug =
      data.organizationName.toLowerCase().replace(/[^a-z0-9]+/g, "-") +
      "-" +
      Date.now().toString(36);

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(data.password, salt);

    // Organization and owner are created together or not at all.
    const db = await getDb();
    const { org, user } = await db.tx(async (t) => {
      const org = await OrganizationsRepository.create(
        {
          orgId: `org_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: data.organizationName,
          slug: orgSlug,
          plan: "Pro",
          credits: 250,
        },
        t
      );
      const user = await UsersRepository.create(
        {
          userId: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: data.name,
          email: data.email.toLowerCase(),
          passwordHash,
          role: "owner",
          organizationId: org.orgId,
        },
        t
      );
      return { org, user };
    });

    const token = jwt.sign(
      {
        userId: user.userId,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: org.orgId,
      },
      ENV.JWT_SECRET,
      { expiresIn: "7d" }
    );

    return {
      user: {
        id: user.userId,
        name: user.name,
        email: user.email,
        role: user.role,
        avatarInitials: user.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "AG",
      },
      organization: {
        id: org.orgId,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        credits: org.credits,
      },
      token,
    };
  }

  static async loginUser(data: { email: string; password: string }) {
    const user = await UsersRepository.findByEmail(data.email.toLowerCase());
    // Invited members have no password of their own until they accept the invitation.
    if (!user || user.status === "invited") {
      throw new Error("INVALID_CREDENTIALS");
    }

    const validPassword = await bcrypt.compare(data.password, user.passwordHash);
    if (!validPassword) {
      throw new Error("INVALID_CREDENTIALS");
    }

    // Every user row references its organization (foreign key), so a missing org means a
    // corrupted account; refuse rather than inventing a new organization.
    const org = await OrganizationsRepository.findById(user.organizationId);
    if (!org) {
      throw new Error("INVALID_CREDENTIALS");
    }

    const token = jwt.sign(
      {
        userId: user.userId,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: org.orgId,
      },
      ENV.JWT_SECRET,
      { expiresIn: "7d" }
    );

    return {
      user: {
        id: user.userId,
        name: user.name,
        email: user.email,
        role: user.role,
        avatarInitials: user.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "AG",
      },
      organization: {
        id: org.orgId,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        credits: org.credits,
      },
      token,
    };
  }

  static async getUserProfile(userId: string) {
    const user = await UsersRepository.findById(userId);
    if (!user) return null;
    const org = await OrganizationsRepository.findById(user.organizationId);
    return {
      user: {
        id: user.userId,
        name: user.name,
        email: user.email,
        role: user.role,
        avatarInitials: user.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "AG",
      },
      organization: org
        ? {
            id: org.orgId,
            name: org.name,
            slug: org.slug,
            plan: org.plan,
            credits: org.credits,
          }
        : null,
    };
  }
}
