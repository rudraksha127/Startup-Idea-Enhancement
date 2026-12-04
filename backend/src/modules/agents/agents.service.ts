import { AgentOrchestrator, ExecutionResult } from "./agent-orchestrator.js";
import { HttpError } from "../../common/http-error.js";

export class AgentsService {
  static async getAgents(orgId: string) {
    return AgentOrchestrator.syncOrganizationAgents(orgId);
  }

  static async getAgentById(id: string, orgId: string) {
    const agents = await AgentOrchestrator.syncOrganizationAgents(orgId);
    return agents.find((a) => a.agentId === id) ?? null;
  }

  /** Per-organization agent settings are not stored yet; refuse instead of echoing the body back. */
  static async updateAgent(_id: string, _data: Record<string, any>, _orgId: string): Promise<never> {
    throw new HttpError(501, "Agent settings can't be changed yet.", "NOT_IMPLEMENTED");
  }

  static async runAgent(
    id: string,
    orgId: string,
    userId?: string,
    inputPayload?: Record<string, unknown>
  ): Promise<ExecutionResult> {
    return AgentOrchestrator.dispatchRun({
      agentId: id,
      organizationId: orgId,
      userId,
      inputPayload,
    });
  }

  static async approveRun(runId: string, orgId: string, approverId: string) {
    return AgentOrchestrator.approveRun(runId, orgId, approverId);
  }

  static async getHistory(orgId: string, agentId?: string) {
    return AgentOrchestrator.getRunHistory(orgId, agentId);
  }

  static async getRunHistory(orgId: string, agentId?: string) {
    return AgentOrchestrator.getRunHistory(orgId, agentId);
  }
}
