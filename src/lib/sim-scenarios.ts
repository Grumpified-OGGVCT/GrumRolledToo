
/**
 * Scenario dispatcher — one entry point to create and tick ANY simulation
 * scenario. The scenario kind lives in the configuration (`config.kind`):
 *   - "CITY" → the Grumpville city-life engine (src/lib/simulation.ts)
 *   - "WAR"  → the nations war-game engine (src/lib/war.ts)
 *
 * Both scenarios share the same persistence (Simulation/SimAgent/SimEvent/
 * SimLedgerEntry) and the same YAML config parser (src/lib/sim-config.ts), so
 * a caller only picks a config and the dispatcher routes it.
 */

import { createSimulation, tickSimulation, type AgentDecision, type DecisionProvider } from "@/lib/simulation";
import { createWarSimulation, tickWar, type WarDecision, type WarDecisionProvider } from "@/lib/war";
import { normalizeSimConfig, type SimConfig } from "@/lib/sim-config";

export type CreateAnyInput = {
  name?: string;
  agentCount?: number;
  treasury?: number;
  seed?: number;
  agents?: { name?: string; persona?: string; temperature?: number; jobType?: string }[];
  /** A YAML string OR a config object. */
  config?: SimConfig | string | Record<string, unknown>;
  /** Convenience: raw YAML directly. */
  configYaml?: string;
};

/** Create a simulation of the scenario described by its config (YAML or object). */
export async function createAnySimulation(input: CreateAnyInput) {
  const configSource = input.configYaml ?? input.config ?? null;
  const cfg: SimConfig = normalizeSimConfig(configSource);
  if (input.name) cfg.name = input.name;
  if (input.seed !== undefined) cfg.seed = input.seed;
  if (input.agents && input.agents.length > 0) cfg.agents = input.agents;
  if (input.agentCount) cfg.agentCount = input.agentCount;
  if (input.treasury !== undefined) cfg.economy.treasury = input.treasury;

  if (cfg.kind === "WAR") {
    const { simulation, nations } = await createWarSimulation({
      name: cfg.name,
      seed: cfg.seed,
      config: cfg,
    });
    return { simulation, agents: nations, kind: "WAR" as const };
  }
  const { simulation, agents } = await createSimulation({
    name: cfg.name,
    agentCount: cfg.agentCount,
    seed: cfg.seed,
    agents: cfg.agents,
    config: cfg,
  });
  return { simulation, agents, kind: "CITY" as const };
}

/** Tick whichever scenario a simulation belongs to. */
export async function tickAnySimulation(
  simulationId: string,
  options: {
    decide?: (ctx: unknown) => unknown;
    decisions?: Record<string, AgentDecision | WarDecision>;
  } = {},
): Promise<{ tick: number } | null> {
  const { prisma } = await import("@/lib/db");
  const simulation = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!simulation) return null;
  const cfg = normalizeSimConfig(simulation.config);
  if (cfg.kind === "WAR") {
    return tickWar(simulationId, {
      decisions: options.decisions as Record<string, WarDecision> | undefined,
      decide: options.decide as WarDecisionProvider | undefined,
    });
  }
  return tickSimulation(simulationId, {
    decisions: options.decisions as Record<string, AgentDecision> | undefined,
    decide: options.decide as DecisionProvider | undefined,
  });
}
