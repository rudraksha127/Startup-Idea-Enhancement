import { ProjectUpdateSchema } from "../../validators/update-schemas.js";
import { createProjectSchema } from "../../validators/business.validator.js";
import { HttpError } from "../../common/http-error.js";
import { ProjectsRepository } from "../../repositories/projects.repository.js";
import { ClientsRepository } from "../../repositories/clients.repository.js";
import { ProjectRecord } from "../../infrastructure/persistence/records.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";

export class ProjectsService {
  static async getProjects(orgId: string, clientId?: string): Promise<ProjectRecord[]> {
    const all = await ProjectsRepository.findByOrg(orgId);
    return clientId ? all.filter((p) => p.clientId === clientId) : all;
  }

  static async getProjectById(id: string, orgId: string): Promise<ProjectRecord | null> {
    return ProjectsRepository.findById(id, orgId);
  }

  /**
   * A project always belongs to an existing client of the same organization. The client's
   * project count moves in the same transaction. Budget is what the user entered (0 if none).
   */
  static async createProject(data: unknown, orgId: string): Promise<ProjectRecord> {
    const input = createProjectSchema.parse(data ?? {});
    const db = await getDb();
    return db.tx(async (t) => {
      const client = await ClientsRepository.findById(input.clientId, orgId, t);
      if (!client) throw new HttpError(404, "Client not found", "CLIENT_NOT_FOUND");
      const project = await ProjectsRepository.create(
        {
          projectId: newId("prj"),
          organizationId: orgId,
          clientId: client.clientId,
          clientName: client.name,
          name: input.name,
          subtitle: input.subtitle,
          type: input.type ?? "",
          status: "Active",
          budget: input.budget,
          amountPaid: 0,
          amountDue: input.budget,
          progress: 0,
          deadline: input.deadline,
        },
        t
      );
      await t.query(
        "update public.clients set projects_count = projects_count + 1, updated_at = now() where client_id = $1 and organization_id = $2",
        [client.clientId, orgId]
      );
      return project;
    });
  }

  static async updateProject(id: string, data: unknown, orgId: string): Promise<ProjectRecord | null> {
    const patch = ProjectUpdateSchema.parse(data ?? {});
    const project = await ProjectsRepository.findById(id, orgId);
    if (!project) return null;
    const next = { ...patch } as Partial<ProjectRecord>;
    // Keep the due amount consistent with a changed budget.
    if (patch.budget !== undefined) next.amountDue = Math.max(0, patch.budget - (project.amountPaid ?? 0));
    if (patch.status === "Completed" && patch.progress === undefined) next.progress = 100;
    return ProjectsRepository.update(project.projectId, orgId, next);
  }
}
