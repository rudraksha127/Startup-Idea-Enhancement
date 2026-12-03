import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { ProjectRecord, TaskRecord } from "../infrastructure/persistence/zoho-catalyst/catalyst.types.js";

const INSERTABLE = [
  "projectId", "clientId", "clientName", "organizationId", "name", "subtitle", "type", "status", "budget",
  "amountPaid", "amountDue", "progress", "deadline", "milestonesJson",
] as const;
const UPDATABLE = INSERTABLE.filter((k) => k !== "projectId" && k !== "organizationId");
const TASK_INSERTABLE = ["taskId", "projectId", "organizationId", "title", "status", "priority", "assignee", "dueDate"] as const;

const map = (r: Record<string, unknown>) => fromRow<ProjectRecord>(r);

export class ProjectsRepository {
  static async findByOrg(orgId: string, q?: SqlExecutor): Promise<ProjectRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.projects where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map(map);
  }

  /** Tenant-scoped lookup. */
  static async findById(projectId: string, orgId: string, q?: SqlExecutor): Promise<ProjectRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.projects where project_id = $1 and organization_id = $2", [
      projectId,
      orgId,
    ]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async create(data: Omit<ProjectRecord, "ROWID" | "createdAt" | "updatedAt">, q?: SqlExecutor): Promise<ProjectRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, projectId: data.projectId || newId("prj") }, INSERTABLE);
    const { rows } = await db.query(insertSql("projects", cols), vals);
    return map(rows[0]);
  }

  static async update(projectId: string, orgId: string, data: Partial<ProjectRecord>, q?: SqlExecutor): Promise<ProjectRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(projectId, orgId, db);
      if (!existing) throw new HttpError(404, "Projects record not found", "NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.projects set ${setClause(cols, 3)} where project_id = $1 and organization_id = $2 returning *`,
      [projectId, orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Projects record not found", "NOT_FOUND");
    return map(rows[0]);
  }

  static async delete(projectId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rowCount } = await db.query("delete from public.projects where project_id = $1 and organization_id = $2", [
      projectId,
      orgId,
    ]);
    return rowCount > 0;
  }

  static async findTasks(projectId: string, orgId: string, q?: SqlExecutor): Promise<TaskRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.tasks where project_id = $1 and organization_id = $2 order by created_at",
      [projectId, orgId]
    );
    return rows.map((r) => fromRow<TaskRecord>(r));
  }

  static async createTask(data: Omit<TaskRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<TaskRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, taskId: data.taskId || newId("tsk") }, TASK_INSERTABLE);
    const { rows } = await db.query(insertSql("tasks", cols), vals);
    return fromRow<TaskRecord>(rows[0]);
  }
}
