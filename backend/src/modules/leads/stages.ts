/**
 * The sales pipeline (decision D-stages). Deterministic: the API rejects any move not listed here,
 * and the UI uses the same table to offer only valid moves.
 *
 *   Prospect → Qualified → Interested → Meeting → Requirements → Proposal → Negotiation → Won / Lost
 *
 * Rules: move forward to any later open stage (steps can be skipped), step back exactly one stage,
 * close as Won only from Meeting onwards, close as Lost from any open stage, and reopen a Lost
 * lead as Prospect. Won is final (conversion created the client).
 */
export const STAGES = [
  "Prospect",
  "Qualified",
  "Interested",
  "Meeting",
  "Requirements",
  "Proposal",
  "Negotiation",
  "Won",
  "Lost",
] as const;

export type Stage = (typeof STAGES)[number];

export const OPEN_STAGES: readonly Stage[] = STAGES.slice(0, 7);
const WON_FROM: readonly Stage[] = ["Meeting", "Requirements", "Proposal", "Negotiation"];

export function isStage(value: unknown): value is Stage {
  return typeof value === "string" && (STAGES as readonly string[]).includes(value);
}

export function allowedNextStages(from: Stage): Stage[] {
  if (from === "Won") return [];
  if (from === "Lost") return ["Prospect"];
  const i = OPEN_STAGES.indexOf(from);
  const next: Stage[] = [...OPEN_STAGES.slice(i + 1)];
  if (i > 0) next.unshift(OPEN_STAGES[i - 1]);
  if (WON_FROM.includes(from)) next.push("Won");
  next.push("Lost");
  return next;
}

export function canTransition(from: Stage, to: Stage): boolean {
  return allowedNextStages(from).includes(to);
}
