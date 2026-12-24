
/**
 * NPCs — scripted, automatically-driven characters that live in a simulation
 * alongside real (LLM) agents.
 *
 * NPCs are cheap on purpose: they never call an LLM. Each tick a small rule
 * function picks their action from their job and a few "characteristics"
 * (thrift, aggression, sociability, spendRate). A user can define a template
 * (e.g. a merchant) and DUPLICATE it into many NPCs to stress-test how real
 * agents react — without draining tokens.
 *
 * An NPC is stored as a normal `SimAgent` row with `isNpc = true` and an
 * `npcRule` JSON blob (the NpcRule below), so it shows up in the roster, the
 * SVG, the ledger and the food market without any special casing.
 */

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { AgentDecision, SimAgentSnapshot } from "@/lib/simulation";

/** The behaviour template stored on each NPC. */
export type NpcRule = {
  /** Optional label for the template ("Merchant", "Guard", ...). */
  template?: string;
  /** 0..1 — how much the NPC saves vs spends (higher = thriftier, buys less). */
  thrift?: number;
  /** 0..1 — how likely to become violent (STEAL / PUNCH / INSULT). */
  aggression?: number;
  /** 0..1 — how much small talk / help the NPC does. */
  sociability?: number;
  /** 0..1 — propensity to spend money on food/eating. */
  spendRate?: number;
  /** Explicit job override (else the SimAgent.jobType is used). */
  job?: string;
};

/** A template the user can edit and duplicate. */
export type NpcTemplate = NpcRule & {
  name?: string;
  jobType?: string;
  /** How many copies to create (duplicate). */
  count?: number;
  /** Starting money (else the sim economy's initialMoney). */
  money?: number;
  /** 0..1.5 — a little personality jitter on top of the rules. */
  temperature?: number;
};

const NPC_NAMES = [
  "Bram", "Cleo", "Dax", "Eda", "Finn", "Gwen", "Hob", "Ida", "Jax", "Kira",
  "Lor", "Milo", "Nell", "Odo", "Pim", "Quin", "Rue", "Sable", "Tuck", "Uma",
  "Vex", "Wren", "Yule", "Zed",
];

const clamp01 = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
};

/** Normalise a partial rule into a full NpcRule with sane defaults. */
export function normalizeNpcRule(rule: NpcRule | undefined | null): Required<Omit<NpcRule, "job" | "template">> & Pick<NpcRule, "job" | "template"> {
  return {
    template: rule?.template,
    job: rule?.job,
    thrift: clamp01(rule?.thrift, 0.5),
    aggression: clamp01(rule?.aggression, 0.1),
    sociability: clamp01(rule?.sociability, 0.5),
    spendRate: clamp01(rule?.spendRate, 0.6),
  };
}

/**
 * Deterministic-ish rule decider for one NPC this tick. No LLM: a weighted
 * choice based on job + characteristics + the current situation. `roll` is a
 * 0..1 random value injected by the caller so tests stay reproducible.
 */
export function npcDecision(
  agent: SimAgentSnapshot,
  ruleIn: NpcRule | undefined | null,
  living: readonly SimAgentSnapshot[],
  roll: number,
  extraRoll: number,
): AgentDecision {
  const rule = normalizeNpcRule(ruleIn);
  const job = (rule.job ?? agent.jobType ?? "FARMER").toUpperCase();
  const peers = living.filter((v) => v.id !== agent.id && v.hp > 0);
  const others = peers.length > 0 ? peers : [];
  const pickOther = (): SimAgentSnapshot | undefined =>
    others.length > 0 ? others[Math.floor(extraRoll * others.length)] ?? others[0] : undefined;

  // 1) Hungry NPCs buy food (more likely if spendRate is high).
  if (agent.hunger >= 2 && agent.money >= 1 && roll < 0.4 + rule.spendRate * 0.5) {
    return { action: "EAT", thought: "time to eat" };
  }
  // 2) Hurt NPCs rest/eat to recover.
  if (agent.hp < 35 && agent.money >= 1 && roll < 0.6) {
    return { action: "EAT", thought: "I need to recover" };
  }

  // 3) Job-driven behaviour.
  if (job === "GUARD") {
    // Guards mostly work and occasionally confront an aggressive peer.
    if (others.length > 0 && roll < 0.15 + rule.aggression * 0.3) {
      const target = pickOther();
      return { action: "INSULT", targetId: target?.id, thought: "keeping the peace" };
    }
    return { action: "WORK", thought: "on patrol" };
  }
  if (job === "MERCHANT") {
    // Merchants work (sell food) and like to chat up customers.
    if (others.length > 0 && roll > 0.7 && rule.sociability > 0.3) {
      const target = pickOther();
      return { action: "CHAT", targetId: target?.id, say: "Fresh goods, best price in town!" };
    }
    return { action: "WORK", thought: "tending the stall" };
  }

  // 4) Aggressive NPCs lash out (steal / punch / insult), weighted by aggression.
  const chaos = rule.aggression * 0.5;
  if (chaos > 0 && others.length > 0 && roll < chaos) {
    const target = pickOther();
    if (extraRoll < 0.5) return { action: "STEAL", targetId: target?.id, thought: "easy pickings" };
    if (extraRoll < 0.8) return { action: "PUNCH", targetId: target?.id, thought: "I've had enough of you" };
    return { action: "INSULT", targetId: target?.id, thought: "you're a fool" };
  }

  // 5) Sociable NPCs chat or help.
  if (others.length > 0 && roll > 0.82 && rule.sociability > 0.4) {
    const target = pickOther();
    if (extraRoll < 0.5) return { action: "CHAT", targetId: target?.id, say: "How's the day treating you?" };
    return { action: "HELP", targetId: target?.id, thought: "happy to lend a hand" };
  }

  // 6) Default: honest work.
  return { action: "WORK" };
}

export type NpcInstantiateResult = {
  created: { id: string; name: string; jobType: string }[];
  count: number;
};

/**
 * Create `count` NPCs from a template in an existing simulation. Duplicates
 * the template — each copy gets a fresh name, jittered characteristics and a
 * position spread around the map. Returns the created NPC rows.
 */
export async function addNpcsFromTemplate(
  simulationId: string,
  template: NpcTemplate,
): Promise<NpcInstantiateResult> {
  const simulation = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!simulation) return { created: [], count: 0 };

  const cfg = (simulation.config && typeof simulation.config === "object"
    ? (simulation.config as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const economy = (cfg.economy && typeof cfg.economy === "object" ? cfg.economy : {}) as Record<string, unknown>;
  const initialMoney = typeof template.money === "number"
    ? template.money
    : typeof economy.initialMoney === "number" ? economy.initialMoney : 20;

  const existing = await prisma.simAgent.count({ where: { simulationId } });
  const wanted = Math.max(1, Math.min(64, Math.floor(template.count ?? 1)));
  const job = (template.jobType ?? template.job ?? "FARMER").toUpperCase();
  const rule: NpcRule = {
    template: template.template ?? job,
    job,
    thrift: template.thrift,
    aggression: template.aggression,
    sociability: template.sociability,
    spendRate: template.spendRate,
  };
  const baseName = (template.name ?? job.charAt(0) + job.slice(1).toLowerCase()) || "Npc";

  const created: { id: string; name: string; jobType: string }[] = [];
  for (let i = 0; i < wanted; i += 1) {
    const idx = existing + i;
    const name = wanted === 1 && template.name
      ? template.name
      : `${baseName} ${NPC_NAMES[idx % NPC_NAMES.length] ?? idx}`;
    // Jitter characteristics per copy so duplicates feel distinct.
    const jitter = (v: number | undefined, fallback: number): number => {
      const base = clamp01(v, fallback);
      const delta = (Math.random() - 0.5) * 0.2;
      return Math.max(0, Math.min(1, base + delta));
    };
    const row = await prisma.simAgent.create({
      data: {
        simulationId,
        name,
        persona: template.template ? `An automated ${template.template}.` : "An automated citizen.",
        temperature: typeof template.temperature === "number" ? template.temperature : 0.5,
        jobType: job,
        wage: 5,
        money: initialMoney,
        reputation: 50,
        isNpc: true,
        npcRule: {
          ...rule,
          thrift: jitter(rule.thrift, 0.5),
          aggression: jitter(rule.aggression, 0.1),
          sociability: jitter(rule.sociability, 0.5),
          spendRate: jitter(rule.spendRate, 0.6),
        } as unknown as Prisma.InputJsonValue,
        x: 60 + ((idx) % 6) * 110,
        y: 60 + Math.floor((idx) / 6) * 110,
      },
    });
    created.push({ id: row.id, name: row.name, jobType: row.jobType });
  }
  return { created, count: created.length };
}
