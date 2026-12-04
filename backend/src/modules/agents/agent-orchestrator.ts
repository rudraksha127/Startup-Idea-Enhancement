import { CANONICAL_AGENTS, getCanonicalAgent, AgentDefinition, IMPLEMENTED_AGENT_IDS } from "./definitions/index.js";
import { AgentsRepository } from "../../repositories/agents.repository.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { AuditLogsRepository } from "../../repositories/audit-logs.repository.js";
import { estimateTokens } from "./llm-gateway.js";
import { HttpError } from "../../common/http-error.js";

export type AgentExecutionStatus =
  | "CREATED"
  | "QUEUED"
  | "VALIDATING"
  | "RUNNING"
  | "AWAITING_APPROVAL"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export interface ExecutionRequest {
  agentId: string;
  organizationId: string;
  userId?: string;
  inputPayload?: Record<string, unknown>;
  forceRun?: boolean;
  idempotencyKey?: string;
}

export interface IAgentExecutionLog {
  timestamp: Date | string;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  metadata?: Record<string, unknown>;
}

export interface ExecutionResult {
  runId: string;
  agentId: string;
  agentName: string;
  status: AgentExecutionStatus;
  outputPayload?: Record<string, unknown>;
  requiresApproval: boolean;
  tokensUsed: number;
  durationMs: number;
  costEstimatedUsd: number;
  logs: IAgentExecutionLog[];
}

export class AgentOrchestrator {
  private static registeredAgents: Map<string, AgentDefinition> = new Map();
  private static idempotencyCache: Map<string, Promise<ExecutionResult>> = new Map();
  /** Agents registered at run time (with their own real execute), in addition to IMPLEMENTED_AGENT_IDS. */
  private static extraImplemented: Set<string> = new Set();

  /** Registers an agent whose execute() does real work. Used by tests and future modules. */
  static registerAgent(def: AgentDefinition) {
    if (this.registeredAgents.size === 0) this.initialize();
    this.registeredAgents.set(def.id, def);
    this.extraImplemented.add(def.id);
  }

  static isImplemented(agentId: string): boolean {
    return IMPLEMENTED_AGENT_IDS.has(agentId) || this.extraImplemented.has(agentId);
  }

  private static assertImplemented(agentDef: AgentDefinition) {
    if (!this.isImplemented(agentDef.id)) {
      throw new HttpError(
        501,
        `${agentDef.name} is not built yet: it would only return placeholder text, so it does not run.`,
        "AGENT_NOT_IMPLEMENTED"
      );
    }
  }

  static initialize() {
    CANONICAL_AGENTS.forEach((agent) => {
      this.registeredAgents.set(agent.id, agent);
    });
  }

  static getRegisteredAgents(): AgentDefinition[] {
    if (this.registeredAgents.size === 0) {
      this.initialize();
    }
    return Array.from(this.registeredAgents.values());
  }

  static getAgentDefinition(agentId: string): AgentDefinition | undefined {
    if (this.registeredAgents.size === 0) {
      this.initialize();
    }
    return this.registeredAgents.get(agentId) || getCanonicalAgent(agentId);
  }

  /** The agent catalogue, with whether each one actually runs. Nothing here is per-organization yet. */
  static async syncOrganizationAgents(_orgId: string): Promise<any[]> {
    return this.getRegisteredAgents().map((agent) => {
      const available = this.isImplemented(agent.id);
      return {
        agentId: agent.id,
        name: agent.name,
        category: agent.category,
        role: agent.role,
        description: agent.description,
        available,
        status: available ? "Available" : "Not built yet",
        engine: available ? "Fixed rules (no AI model)" : null,
        requiresApproval: agent.requiresApproval,
        autonomyLevel: agent.autonomyLevel,
        version: agent.version,
      };
    });
  }

  /**
   * Dispatches and executes an AI agent run following the strict state machine:
   * CREATED → QUEUED → VALIDATING → RUNNING → AWAITING_APPROVAL / COMPLETED / FAILED
   */
  static async dispatchRun(req: ExecutionRequest): Promise<ExecutionResult> {
    if (req.idempotencyKey) {
      const cacheKey = `${req.organizationId}:${req.agentId}:${req.idempotencyKey}`;
      const existing = this.idempotencyCache.get(cacheKey);
      if (existing) return existing;
      const promise = this.executeDispatchRun(req);
      if (this.idempotencyCache.size >= 200) {
        const oldest = this.idempotencyCache.keys().next().value;
        if (oldest) this.idempotencyCache.delete(oldest);
      }
      this.idempotencyCache.set(cacheKey, promise);
      promise.catch(() => this.idempotencyCache.delete(cacheKey));
      return promise;
    }
    return this.executeDispatchRun(req);
  }

  private static async executeDispatchRun(req: ExecutionRequest): Promise<ExecutionResult> {
    const startTime = Date.now();
    const logs: IAgentExecutionLog[] = [];
    const statusHistory: Array<{ status: AgentExecutionStatus; timestamp: Date; reason?: string }> = [];

    const addLog = (level: "info" | "warn" | "error" | "debug", message: string, metadata?: Record<string, unknown>) => {
      logs.push({ timestamp: new Date(), level, message, metadata });
    };

    const addStatusTransition = (status: AgentExecutionStatus, reason?: string) => {
      statusHistory.push({ status, timestamp: new Date(), reason });
    };

    // 1. Discovery
    addStatusTransition("CREATED", "Dispatch requested");
    const agentDef = this.getAgentDefinition(req.agentId);
    if (!agentDef) {
      throw new HttpError(404, `AGENT_NOT_FOUND: Unknown agent '${req.agentId}'`, "AGENT_NOT_FOUND");
    }
    this.assertImplemented(agentDef);

    addStatusTransition("QUEUED", "Execution slot allocated");
    addLog("info", `Enqueued ${agentDef.name} [v${agentDef.version}] for execution`);

    // 2. Input validation first, so a bad request never costs a credit.
    addStatusTransition("VALIDATING", "Validating input & reserving credit budget");
    let validatedInput: any = {};
    try {
      validatedInput = agentDef.inputSchema.parse(req.inputPayload || {});
      addLog("info", "Input parameters passed schema validation");
    } catch (valErr: any) {
      addStatusTransition("FAILED", "Input schema validation failure");
      addLog("error", `Schema validation error: ${valErr.message}`);
      throw new HttpError(400, `VALIDATION_FAILED: ${valErr.message}`, "VALIDATION_FAILED");
    }

    // 3. Budget: one atomic conditional UPDATE; works across processes. Unknown org gets nothing.
    const remaining = await OrganizationsRepository.reserveCredits(req.organizationId, 1);
    if (remaining === null) {
      addStatusTransition("FAILED", "Insufficient organization credits");
      addLog("error", "Execution rejected: no credits available for this organization");
      throw new HttpError(402, "INSUFFICIENT_CREDITS: Please recharge organization credits.", "INSUFFICIENT_CREDITS");
    }

    // 4. Execution or Human Approval Gate
    const runId = `run_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const isHumanGateRequired = agentDef.requiresApproval && !req.forceRun;

    if (isHumanGateRequired) {
      addStatusTransition("AWAITING_APPROVAL", "Human approval required for supervised action");
      addLog("warn", "Execution paused: Awaiting founder/admin authorization sign-off");

      const pendingPayload = {
        requiresApproval: true,
        prompt: `Approval requested for ${agentDef.name} execution.`,
        pendingInput: validatedInput,
      };
      const executionRecord = {
        runId,
        agentId: agentDef.id,
        agentName: agentDef.name,
        status: "AWAITING_APPROVAL" as AgentExecutionStatus,
        outputPayload: pendingPayload,
        requiresApproval: true,
        tokensUsed: 0,
        durationMs: Date.now() - startTime,
        costEstimatedUsd: 0,
        logs,
      };

      await AgentsRepository.logExecution({
        executionId: runId,
        agentId: agentDef.id,
        organizationId: req.organizationId,
        status: "PAUSED",
        inputJson: JSON.stringify(validatedInput),
        outputJson: JSON.stringify(executionRecord.outputPayload),
        tokenCount: 0,
        latencyMs: executionRecord.durationMs,
      });

      return executionRecord;
    }

    // 5. Running
    addStatusTransition("RUNNING", "Agent executing business logic & tools");
    addLog("info", `Executing deterministic logic with ${agentDef.tools.length} available tools`);

    let outputResult: any;
    try {
      outputResult = await agentDef.execute(validatedInput, {
        organizationId: req.organizationId,
        userId: req.userId,
        runId,
        log: addLog,
      });

      addStatusTransition("COMPLETED", "Agent finished work cleanly");
      addLog("info", "Execution completed successfully");
    } catch (execErr: any) {
      addStatusTransition("FAILED", `Runtime execution error: ${execErr.message}`);
      addLog("error", `Execution failed: ${execErr.message}`);
      await OrganizationsRepository.refundCredits(req.organizationId, 1).catch(() => undefined);
      throw execErr;
    }

    const durationMs = Date.now() - startTime;
    const tokensUsed = estimateTokens(JSON.stringify(validatedInput) + JSON.stringify(outputResult));
    const costEstimatedUsd = 0; // rule-based agents call no paid model

    await AgentsRepository.logExecution({
      executionId: runId,
      agentId: agentDef.id,
      organizationId: req.organizationId,
      status: "COMPLETED",
      inputJson: JSON.stringify(validatedInput),
      outputJson: JSON.stringify(outputResult),
      tokenCount: tokensUsed,
      latencyMs: durationMs,
    });

    return {
      runId,
      agentId: agentDef.id,
      agentName: agentDef.name,
      status: "COMPLETED",
      outputPayload: outputResult,
      requiresApproval: false,
      tokensUsed,
      durationMs,
      costEstimatedUsd,
      logs,
    };
  }

  /**
   * Approves a paused (AWAITING_APPROVAL / stored as PAUSED) run and executes it exactly once.
   *
   * - The run must exist in the caller's organization (404 otherwise).
   * - PAUSED → RUNNING is a compare-and-set; a second or concurrent approval gets 409 and
   *   never executes the agent again.
   * - The stored, already-validated input is re-parsed against the agent's schema.
   * - The approver is written to the append-only audit log and into the run output.
   * - Credit was reserved when the run was dispatched, so approval does not charge again.
   */
  static async approveRun(runId: string, orgId: string, approverId: string): Promise<ExecutionResult> {
    const startTime = Date.now();
    const logs: IAgentExecutionLog[] = [];
    const addLog = (level: IAgentExecutionLog["level"], message: string, metadata?: Record<string, unknown>) => {
      logs.push({ timestamp: new Date(), level, message, metadata });
    };

    const run = await AgentsRepository.findExecution(runId, orgId);
    if (!run) throw new HttpError(404, "Run not found", "RUN_NOT_FOUND");
    if (run.status !== "PAUSED") {
      throw new HttpError(409, `Run is ${run.status}, not awaiting approval`, "RUN_NOT_AWAITING_APPROVAL");
    }

    const agentDef = this.getAgentDefinition(run.agentId);
    if (!agentDef) throw new HttpError(409, `Agent '${run.agentId}' is no longer registered`, "AGENT_NOT_FOUND");
    this.assertImplemented(agentDef);

    let validatedInput: any;
    try {
      validatedInput = agentDef.inputSchema.parse(JSON.parse(run.inputJson || "{}"));
    } catch (err: any) {
      await AgentsRepository.transitionExecution(runId, orgId, "PAUSED", "FAILED", {
        outputJson: JSON.stringify({ error: "Stored input no longer valid", approvedBy: approverId }),
      });
      throw new HttpError(422, `Stored run input failed validation: ${err.message}`, "VALIDATION_FAILED");
    }

    // Claim the run. Only one caller can win this transition.
    const claimed = await AgentsRepository.transitionExecution(runId, orgId, "PAUSED", "RUNNING");
    if (!claimed) throw new HttpError(409, "Run was already approved or decided", "RUN_NOT_AWAITING_APPROVAL");

    await AuditLogsRepository.log({
      auditId: "",
      organizationId: orgId,
      userId: approverId,
      action: "agent_run.approved",
      resource: `agent_execution:${runId}`,
      metadataJson: JSON.stringify({ agentId: agentDef.id }),
    });
    addLog("info", `Approved by ${approverId}; executing ${agentDef.name}`);

    let outputResult: any;
    try {
      outputResult = await agentDef.execute(validatedInput, {
        organizationId: orgId,
        userId: approverId,
        runId,
        log: addLog,
      });
    } catch (execErr: any) {
      addLog("error", `Execution failed: ${execErr.message}`);
      await OrganizationsRepository.refundCredits(orgId, 1).catch(() => undefined);
      await AgentsRepository.transitionExecution(runId, orgId, "RUNNING", "FAILED", {
        outputJson: JSON.stringify({ error: execErr.message, approvedBy: approverId }),
        latencyMs: Date.now() - startTime,
      });
      throw execErr;
    }

    const durationMs = Date.now() - startTime;
    const tokensUsed = estimateTokens(JSON.stringify(validatedInput) + JSON.stringify(outputResult));
    const outputPayload = { ...outputResult, approvedBy: approverId };
    await AgentsRepository.transitionExecution(runId, orgId, "RUNNING", "COMPLETED", {
      outputJson: JSON.stringify(outputPayload),
      tokenCount: tokensUsed,
      latencyMs: durationMs,
    });
    addLog("info", "Execution completed successfully");

    return {
      runId,
      agentId: agentDef.id,
      agentName: agentDef.name,
      status: "COMPLETED",
      outputPayload,
      requiresApproval: false,
      tokensUsed,
      durationMs,
      costEstimatedUsd: 0,
      logs,
    };
  }

  /** Stored runs for the organization (optionally one agent), newest first, as recorded. */
  static async getRunHistory(orgId: string, agentId?: string, limit = 50) {
    const executions = await AgentsRepository.findExecutions(orgId, agentId);
    const parse = (json?: string) => {
      try {
        return json ? JSON.parse(json) : null;
      } catch {
        return null;
      }
    };
    return executions.slice(0, limit).map((e) => ({
      runId: e.executionId,
      agentId: e.agentId,
      agentName: this.getAgentDefinition(e.agentId)?.name ?? e.agentId,
      status: e.status === "PAUSED" ? "AWAITING_APPROVAL" : e.status,
      input: parse(e.inputJson),
      output: parse(e.outputJson),
      durationMs: e.latencyMs,
      createdAt: e.createdAt,
    }));
  }
}
