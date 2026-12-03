import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { AgentConfigRecord, AgentExecutionRecord } from "../infrastructure/persistence/records.js";

const CONFIG_COLUMNS = ["configId", "agentId", "name", "model", "systemPrompt", "temperature", "maxTokens", "isEnabled"] as const;
const EXECUTION_INSERTABLE = [
  "executionId", "agentId", "organizationId", "status", "inputJson", "outputJson", "tokenCount", "latencyMs",
] as const;
const EXECUTION_PATCHABLE = ["status", "outputJson", "tokenCount", "latencyMs"] as const;

const mapExecution = (r: Record<string, unknown>) => fromRow<AgentExecutionRecord>(r);

export class AgentsRepository {
  static async findConfig(agentId: string, q?: SqlExecutor): Promise<AgentConfigRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.agent_configs where agent_id = $1", [agentId]);
    return rows[0] ? fromRow<AgentConfigRecord>(rows[0]) : null;
  }

  /** Upserts the configuration for an agent (one row per agent). */
  static async saveConfig(data: Omit<AgentConfigRecord, "ROWID" | "updatedAt">, q?: SqlExecutor): Promise<AgentConfigRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, configId: data.configId || newId("agcfg") }, CONFIG_COLUMNS);
    const updates = cols.filter((c) => c !== "config_id" && c !== "agent_id").map((c) => `${c} = excluded.${c}`);
    const { rows } = await db.query(
      `${insertSql("agent_configs", cols).replace(" returning *", "")}
       on conflict (agent_id) do update set ${[...updates, "updated_at = now()"].join(", ")}
       returning *`,
      vals
    );
    return fromRow<AgentConfigRecord>(rows[0]);
  }

  static async logExecution(data: Omit<AgentExecutionRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<AgentExecutionRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, executionId: data.executionId || newId("agex") }, EXECUTION_INSERTABLE);
    const { rows } = await db.query(insertSql("agent_executions", cols), vals);
    return mapExecution(rows[0]);
  }

  /** Newest first. */
  static async findExecutions(orgId: string, agentId?: string, q?: SqlExecutor): Promise<AgentExecutionRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = agentId
      ? await db.query(
          "select * from public.agent_executions where organization_id = $1 and agent_id = $2 order by created_at desc",
          [orgId, agentId]
        )
      : await db.query("select * from public.agent_executions where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map(mapExecution);
  }

  static async findExecution(executionId: string, orgId: string, q?: SqlExecutor): Promise<AgentExecutionRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.agent_executions where execution_id = $1 and organization_id = $2",
      [executionId, orgId]
    );
    return rows[0] ? mapExecution(rows[0]) : null;
  }

  /**
   * Atomically moves an execution from `from` to `to` within one tenant (single conditional
   * UPDATE). Returns null when the run does not exist in that tenant or is no longer in `from`.
   */
  static async transitionExecution(
    executionId: string,
    orgId: string,
    from: AgentExecutionRecord["status"],
    to: AgentExecutionRecord["status"],
    patch: Partial<Pick<AgentExecutionRecord, "outputJson" | "tokenCount" | "latencyMs">> = {},
    q?: SqlExecutor
  ): Promise<AgentExecutionRecord | null> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...patch, status: to }, EXECUTION_PATCHABLE);
    const { rows } = await db.query(
      `update public.agent_executions set ${setClause(cols, 4)}
       where execution_id = $1 and organization_id = $2 and status = $3 returning *`,
      [executionId, orgId, from, ...vals]
    );
    return rows[0] ? mapExecution(rows[0]) : null;
  }
}
