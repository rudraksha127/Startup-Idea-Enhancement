import { z } from "zod";
import { TemplatesRepository } from "../../repositories/templates.repository.js";
import { TemplateRecord } from "../../infrastructure/persistence/records.js";
import { HttpError } from "../../common/http-error.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { ProjectsService } from "../projects/projects.service.js";

/** A service package: what the agency sells, for how much, and what is included. */
const packageSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    category: z.string().trim().min(1, "Category is required").max(60),
    description: z.string().trim().max(1000).optional(),
    basePrice: z.coerce.number().nonnegative().max(1e10).default(0),
    features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  })
  .strip();
const applySchema = z
  .object({
    clientId: z.string().trim().min(1, "A client is required"),
    projectName: z.string().trim().max(200).optional(),
    deadline: z.string().optional(),
  })
  .strip();

function parseFeatures(json?: string): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function toPackage(t: TemplateRecord) {
  return {
    id: t.templateId,
    name: t.name,
    category: t.category,
    description: t.description ?? null,
    basePrice: Number(t.basePrice ?? 0),
    features: parseFeatures(t.featuresJson),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt ?? t.createdAt,
  };
}

export class TemplatesService {
  static async listTemplates(orgId: string, category?: string) {
    return (await TemplatesRepository.findByOrg(orgId, category)).map(toPackage);
  }

  static async getTemplateById(id: string, orgId: string) {
    const t = await TemplatesRepository.findById(id, orgId);
    return t ? toPackage(t) : null;
  }

  static async createTemplate(orgId: string, data: unknown) {
    const input = packageSchema.parse(data ?? {});
    const created = await TemplatesRepository.create({
      templateId: newId("tpl"),
      organizationId: orgId,
      name: input.name,
      category: input.category,
      description: input.description,
      basePrice: input.basePrice,
      featuresJson: JSON.stringify(input.features),
    });
    return toPackage(created);
  }

  static async updateTemplate(id: string, orgId: string, data: unknown) {
    const input = packageSchema.partial().parse(data ?? {});
    const updated = await TemplatesRepository.update(id, orgId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.basePrice !== undefined ? { basePrice: input.basePrice } : {}),
      ...(input.features !== undefined ? { featuresJson: JSON.stringify(input.features) } : {}),
    });
    if (!updated) throw new HttpError(404, "Package not found", "TEMPLATE_NOT_FOUND");
    return toPackage(updated);
  }

  static async deleteTemplate(id: string, orgId: string) {
    if (!(await TemplatesRepository.delete(id, orgId))) throw new HttpError(404, "Package not found", "TEMPLATE_NOT_FOUND");
  }

  /** Starts a real project for an existing client, priced at the package's base price. */
  static async applyTemplate(templateId: string, orgId: string, data: unknown) {
    const input = applySchema.parse(data ?? {});
    const pkg = await this.getTemplateById(templateId, orgId);
    if (!pkg) throw new HttpError(404, "Package not found", "TEMPLATE_NOT_FOUND");
    const project = await ProjectsService.createProject(
      {
        clientId: input.clientId,
        name: input.projectName || pkg.name,
        subtitle: pkg.description ?? undefined,
        type: pkg.category,
        budget: pkg.basePrice,
        ...(input.deadline ? { deadline: input.deadline } : {}),
      },
      orgId
    );
    return { project };
  }
}
