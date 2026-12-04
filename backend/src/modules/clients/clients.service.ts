import { ClientUpdateSchema } from "../../validators/update-schemas.js";
import { createClientSchema } from "../../validators/business.validator.js";
import { ClientsRepository } from "../../repositories/clients.repository.js";
import { ClientRecord } from "../../infrastructure/persistence/records.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";

export interface GetClientsQuery {
  orgId?: string;
  status?: string;
  search?: string;
}

export class ClientsService {
  static async getClients(params: GetClientsQuery) {
    if (!params.orgId) {
      return { clients: [], total: 0 };
    }

    let clients = await ClientsRepository.findByOrg(params.orgId);

    if (params.status && params.status !== "All") {
      clients = clients.filter((c) => c.status.toLowerCase() === params.status?.toLowerCase());
    }

    if (params.search && typeof params.search === "string") {
      const q = params.search.toLowerCase();
      clients = clients.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.contactPerson && c.contactPerson.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.domain && c.domain.toLowerCase().includes(q))
      );
    }

    return { clients, total: clients.length };
  }

  static async getClientById(id: string, orgId: string): Promise<ClientRecord | null> {
    return ClientsRepository.findById(id, orgId);
  }

  /** Stores only the supplied fields. A new client has no projects until one is created. */
  static async createClient(data: unknown, orgId: string): Promise<ClientRecord> {
    const input = createClientSchema.parse(data ?? {});
    return ClientsRepository.create({
      clientId: newId("cli"),
      organizationId: orgId,
      ...input,
      projectsCount: 0,
    });
  }

  static async updateClient(id: string, data: unknown, orgId: string): Promise<ClientRecord | null> {
    const patch = ClientUpdateSchema.parse(data ?? {});
    const client = await ClientsRepository.findById(id, orgId);
    if (!client) return null;
    return ClientsRepository.update(client.clientId, orgId, patch);
  }
}
