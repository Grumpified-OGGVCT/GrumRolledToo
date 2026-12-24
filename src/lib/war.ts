
/**
 * War scenario engine — many nations led by agents.
 *
 * A war simulation reuses the SimAgent rows as "nations": `name` is the nation
 * (leader), `money` is its treasury, `hp`/`maxHp` is its army strength, and
 * `reputation` is public morale. Territory and diplo state live in
 * `Simulation.config.warState` (JSON), while the human-readable history is
 * written to SimEvent / SimLedgerEntry so the same UI/ledger plumbing works.
 *
 * Actions (chosen by each nation's agent/LLM each tick):
 *   RECRUIT  - spend treasury to grow the army
 *   ATTACK   - assault a rival nation (needs an army); may capture a province
 *   FORTIFY  - spend treasury to raise defences (+army, reduces attack damage)
 *   TAX      - raise treasury from provinces (+money, small morale hit)
 *   TRUCE    - propose peace with a nation for a few ticks
 *   DEVELOP  - grow a province's value (+treasury income)
 */

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { normalizeSimConfig, type SimConfig } from "@/lib/sim-config";

export type WarAction =
  | "RECRUIT"
  | "ATTACK"
  | "FORTIFY"
  | "TAX"
  | "TRUCE"
  | "DEVELOP"
  | "WORK";

export type WarDecision = {
  action: WarAction;
  targetId?: string;
  thought?: string;
};

export type WarNationState = {
  id: string;
  name: string;
  provinces: number;
  army: number;
  treasury: number;
  morale: number;
  alive: boolean;
  capitalIndex: number;
};

export type WarState = {
  nations: WarNationState[];
  /** Truces: key "a>b" => tick until which the truce holds. */
  truces: Record<string, number>;
  winnerId: string | null;
};

export type WarNationSnapshot = {
  id: string;
  name: string;
  provinces: number;
  army: number;
  treasury: number;
  morale: number;
  alive: boolean;
};

export type WarDecisionContext = {
  tick: number;
  nation: WarNationSnapshot;
  rivals: readonly WarNationSnapshot[];
  recentEvents: readonly { tick: number; type: string; detail: string }[];
};

export type WarDecisionProvider = (
  context: WarDecisionContext,
) => WarDecision | Promise<WarDecision>;

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function truceKey(a: string, b: string): string {
  return a < b ? `${a}>${b}` : `${b}>${a}`;
}

function readWarState(config: unknown): WarState {
  const rec = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const ws = rec.warState && typeof rec.warState === "object" ? (rec.warState as Record<string, unknown>) : null;
  if (!ws) return { nations: [], truces: {}, winnerId: null };
  const nationsRaw = Array.isArray(ws.nations) ? ws.nations : [];
  const nations: WarNationState[] = [];
  for (const n of nationsRaw) {
    const r = n && typeof n === "object" ? (n as Record<string, unknown>) : {};
    nations.push({
      id: String(r.id ?? ""),
      name: String(r.name ?? "Nation"),
      provinces: Number(r.provinces ?? 1),
      army: Number(r.army ?? 0),
      treasury: Number(r.treasury ?? 0),
      morale: Number(r.morale ?? 50),
      alive: r.alive !== false,
      capitalIndex: Number(r.capitalIndex ?? 0),
    });
  }
  const truces = (ws.truces && typeof ws.truces === "object" ? ws.truces : {}) as Record<string, number>;
  return { nations, truces, winnerId: ws.winnerId ? String(ws.winnerId) : null };
}

const WAR_NATION_NAMES = ["Valoria", "Kestrel", "Drakmar", "Solis", "Frostheim", "Aurelia", "Mordane", "Thalassa", "Zephyr", "Cinderfall"];

/** Create a war simulation: insert one SimAgent row per nation + war state. */
export async function createWarSimulation(input: {
  name?: string;
  seed?: number;
  config?: unknown;
}): Promise<{ simulation: Awaited<ReturnType<typeof prisma.simulation.create>>; nations: unknown[] }> {
  const cfg: SimConfig = normalizeSimConfig(input.config ?? { kind: "WAR" });
  const war = cfg.war ?? { nations: 4, provincesPerNation: 3, startingArmy: 10, startingTreasury: 120, recruitCost: 12, attackPower: 8, fortifyCost: 10, truceTicks: 3, victoryProvinces: 8 };
  const count = Math.max(2, Math.min(16, Math.floor(war.nations)));
  const seed = input.seed ?? cfg.seed ?? Math.floor(Math.random() * 1_000_000);

  const simulation = await prisma.simulation.create({
    data: {
      name: (cfg.name && cfg.name.trim()) || input.name || "Grump World War",
      seed,
      treasury: 0,
      config: { ...cfg, warState: { nations: [], truces: {}, winnerId: null } } as unknown as Prisma.InputJsonValue,
    },
  });

  const cast = cfg.agents;
  const nations: WarNationState[] = [];
  for (let i = 0; i < count; i += 1) {
    const given = cast[i];
    const name = (given?.name && given.name.trim()) || WAR_NATION_NAMES[i % WAR_NATION_NAMES.length] + (i >= WAR_NATION_NAMES.length ? ` ${i}` : "");
    const persona = given?.persona?.trim() || null;
    const temperature = typeof given?.temperature === "number" ? Math.min(1.5, Math.max(0, given.temperature)) : 0.7;
    const agent = await prisma.simAgent.create({
      data: {
        simulationId: simulation.id,
        name,
        persona,
        temperature,
        jobType: "NATION",
        wage: 0,
        money: war.startingTreasury,
        reputation: 50,
        hp: war.startingArmy,
        maxHp: war.startingArmy * 4,
        status: "ACTIVE",
        alive: true,
        x: 60 + (i % 4) * 130,
        y: 60 + Math.floor(i / 4) * 130,
      },
    });
    nations.push({
      id: agent.id,
      name,
      provinces: war.provincesPerNation,
      army: war.startingArmy,
      treasury: war.startingTreasury,
      morale: 50,
      alive: true,
      capitalIndex: i,
    });
  }

  const state: WarState = { nations, truces: {}, winnerId: null };
  await prisma.simulation.update({
    where: { id: simulation.id },
    data: { config: { ...cfg, warState: state } as unknown as Prisma.InputJsonValue },
  });
  await prisma.simEvent.createMany({
    data: nations.map((n) => ({
      simulationId: simulation.id,
      tick: 0,
      type: "FOUNDED",
      actorId: n.id,
      actorName: n.name,
      detail: `${n.name} rises with ${n.provinces} provinces and an army of ${n.army}`,
    })),
  });
  return { simulation, nations };
}

export function heuristicWarDecision(context: WarDecisionContext, roll: number): WarDecision {
  const { nation, rivals } = context;
  const enemies = rivals.filter((r) => r.alive);
  if (enemies.length === 0) return { action: "TAX" };
  const weakest = [...enemies].sort((a, b) => a.army - b.army)[0];
  if (nation.army > 8 && weakest && roll < 0.35) {
    return { action: "ATTACK", targetId: weakest.id, thought: `strike ${weakest.name} while weak` };
  }
  if (nation.treasury >= 30 && roll < 0.6) return { action: "RECRUIT", thought: "grow the army" };
  if (nation.treasury >= 20 && roll < 0.75) return { action: "FORTIFY", thought: "shores up defences for the coming war" };
  if (roll < 0.85) return { action: "DEVELOP", thought: "invest in the homeland" };
  return { action: "TAX", thought: "fill the war chest" };
}

/** Run one war tick: each nation chooses an action; battles/recruits/etc. resolve. */
export async function tickWar(
  simulationId: string,
  options: { decide?: WarDecisionProvider; decisions?: Record<string, WarDecision> } = {},
): Promise<{ tick: number } | null> {
  const simulation = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!simulation) return null;
  const cfg = normalizeSimConfig(simulation.config);
  const war = cfg.war ?? { nations: 4, provincesPerNation: 3, startingArmy: 10, startingTreasury: 120, recruitCost: 12, attackPower: 8, fortifyCost: 10, truceTicks: 3, victoryProvinces: 8 };
  const state = readWarState(simulation.config);
  if (state.nations.length === 0 || state.winnerId) {
    return { tick: simulation.tick };
  }

  const tick = simulation.tick + 1;
  const rng = makeRng(simulation.seed + tick * 7919);
  const events: Prisma.SimEventCreateManyInput[] = [];
  const ledger: Prisma.SimLedgerEntryCreateManyInput[] = [];
  const recent = await prisma.simEvent.findMany({
    where: { simulationId },
    orderBy: [{ tick: "desc" }, { createdAt: "desc" }],
    take: 12,
    select: { tick: true, type: true, detail: true },
  });

  const living = state.nations.filter((n) => n.alive);
  const snap = (n: WarNationState): WarNationSnapshot => ({
    id: n.id, name: n.name, provinces: n.provinces, army: n.army, treasury: n.treasury, morale: n.morale, alive: n.alive,
  });

  for (const nation of living) {
    if (nation.army <= 0) {
      nation.alive = false;
      events.push({ simulationId, tick, type: "DIED", actorId: nation.id, actorName: nation.name, detail: `${nation.name} has fallen — no army remains` });
      continue;
    }
    const rivals = living.filter((r) => r.id !== nation.id).map(snap);
    let decision: WarDecision;
    const pre = options.decisions?.[nation.id];
    if (pre) {
      decision = pre;
    } else if (options.decide) {
      decision = await options.decide({ tick, nation: snap(nation), rivals, recentEvents: recent });
    } else {
      decision = heuristicWarDecision({ tick, nation: snap(nation), rivals, recentEvents: recent }, rng());
    }

    const action = decision.action;
    if (action === "RECRUIT" && nation.treasury >= war.recruitCost) {
      nation.treasury -= war.recruitCost;
      nation.army += 2;
      events.push({ simulationId, tick, type: "RECRUIT", actorId: nation.id, actorName: nation.name, amount: war.recruitCost, detail: `${nation.name} recruited 2 troops (army ${nation.army})` });
      ledger.push({ simulationId, fromAgentId: nation.id, amount: war.recruitCost, kind: "WAR", memo: `${nation.name} recruited troops` });
    } else if (action === "FORTIFY" && nation.treasury >= war.fortifyCost) {
      nation.treasury -= war.fortifyCost;
      nation.army += 1;
      nation.morale = Math.min(100, nation.morale + 2);
      events.push({ simulationId, tick, type: "FORTIFY", actorId: nation.id, actorName: nation.name, amount: war.fortifyCost, detail: `${nation.name} fortified its borders (army ${nation.army})` });
      ledger.push({ simulationId, fromAgentId: nation.id, amount: war.fortifyCost, kind: "WAR", memo: `${nation.name} fortified` });
    } else if (action === "TAX") {
      const gain = 8 + nation.provinces * 3;
      nation.treasury += gain;
      nation.morale = Math.max(0, nation.morale - 2);
      events.push({ simulationId, tick, type: "TAX", actorId: nation.id, actorName: nation.name, amount: gain, detail: `${nation.name} taxed its provinces for ${gain} (morale ${nation.morale})` });
      ledger.push({ simulationId, toAgentId: nation.id, amount: gain, kind: "WAR", memo: `${nation.name} taxation` });
    } else if (action === "DEVELOP") {
      const gain = 5 + Math.floor(rng() * 6);
      nation.treasury += gain;
      nation.morale = Math.min(100, nation.morale + 1);
      events.push({ simulationId, tick, type: "DEVELOP", actorId: nation.id, actorName: nation.name, amount: gain, detail: `${nation.name} invested in its provinces (+${gain})` });
    } else if (action === "TRUCE" && decision.targetId) {
      const other = living.find((r) => r.id === decision.targetId && r.id !== nation.id);
      if (other) {
        state.truces[truceKey(nation.id, other.id)] = tick + war.truceTicks;
        events.push({ simulationId, tick, type: "TRUCE", actorId: nation.id, actorName: nation.name, targetId: other.id, targetName: other.name, detail: `${nation.name} proposed a truce to ${other.name}` });
      }
    } else if (action === "ATTACK" && decision.targetId) {
      const target = living.find((r) => r.id === decision.targetId && r.id !== nation.id && r.alive);
      if (target) {
        const key = truceKey(nation.id, target.id);
        if ((state.truces[key] ?? 0) > tick) {
          events.push({ simulationId, tick, type: "TRUCE", actorId: nation.id, actorName: nation.name, detail: `${nation.name} respected the truce with ${target.name}` });
        } else {
          // Battle resolution: attacker power vs defender army, with jitter.
          const atk = nation.army * war.attackPower * (0.6 + rng() * 0.8);
          const def = target.army * war.attackPower * (0.6 + rng() * 0.8);
          const atkLoss = Math.max(1, Math.floor(def / war.attackPower) * 0.6);
          const defLoss = Math.max(1, Math.floor(atk / war.attackPower) * 0.6);
          nation.army = Math.max(0, nation.army - Math.round(atkLoss));
          target.army = Math.max(0, target.army - Math.round(defLoss));
          const won = atk > def;
          if (won) {
            nation.provinces += 1;
            target.provinces = Math.max(0, target.provinces - 1);
            const loot = Math.min(target.treasury, 10 + Math.floor(rng() * 15));
            target.treasury -= loot;
            nation.treasury += loot;
            nation.morale = Math.min(100, nation.morale + 3);
            target.morale = Math.max(0, target.morale - 5);
            events.push({ simulationId, tick, type: "BATTLE_WON", actorId: nation.id, actorName: nation.name, targetId: target.id, targetName: target.name, amount: loot, detail: `${nation.name} defeated ${target.name}, seized a province and looted ${loot}` });
            ledger.push({ simulationId, fromAgentId: target.id, toAgentId: nation.id, amount: loot, kind: "WAR", memo: `${nation.name} looted ${target.name}` });
          } else {
            target.morale = Math.min(100, target.morale + 2);
            nation.morale = Math.max(0, nation.morale - 4);
            events.push({ simulationId, tick, type: "BATTLE_LOST", actorId: nation.id, actorName: nation.name, targetId: target.id, targetName: target.name, detail: `${nation.name}'s assault on ${target.name} was repelled` });
          }
          if (target.army <= 0) {
            target.alive = false;
            events.push({ simulationId, tick, type: "DIED", actorId: target.id, actorName: target.name, targetId: nation.id, targetName: nation.name, detail: `${target.name} has fallen to ${nation.name}` });
          }
          if (nation.army <= 0) {
            nation.alive = false;
            events.push({ simulationId, tick, type: "DIED", actorId: nation.id, actorName: nation.name, detail: `${nation.name} was destroyed in its own attack` });
          }
        }
      }
    }

    // Morale / economy drift: provinces pay a little every tick.
    nation.treasury += Math.floor(nation.provinces * 1.5);
  }

  // Victory check: a nation holding >= victoryProvinces wins.
  const champion = state.nations.find((n) => n.alive && n.provinces >= war.victoryProvinces);
  if (champion) {
    state.winnerId = champion.id;
    events.push({ simulationId, tick, type: "VICTORY", actorId: champion.id, actorName: champion.name, detail: `${champion.name} controls ${champion.provinces} provinces and wins the war` });
  } else if (state.nations.filter((n) => n.alive).length <= 1) {
    const survivor = state.nations.find((n) => n.alive);
    if (survivor) {
      state.winnerId = survivor.id;
      events.push({ simulationId, tick, type: "VICTORY", actorId: survivor.id, actorName: survivor.name, detail: `${survivor.name} is the last nation standing` });
    }
  }

  // Persist nation rows back onto SimAgent (money=treasury, hp=army, reputation=morale).
  for (const nation of state.nations) {
    await prisma.simAgent.update({
      where: { id: nation.id },
      data: {
        money: nation.treasury,
        hp: nation.army,
        reputation: nation.morale,
        alive: nation.alive,
        status: nation.alive ? "ACTIVE" : "DEAD",
      },
    });
  }

  if (events.length > 0) await prisma.simEvent.createMany({ data: events });
  if (ledger.length > 0) await prisma.simLedgerEntry.createMany({ data: ledger });

  await prisma.simulation.update({
    where: { id: simulationId },
    data: {
      tick,
      status: state.winnerId ? "ENDED" : "ACTIVE",
      config: { ...cfg, warState: state } as unknown as Prisma.InputJsonValue,
    },
  });
  return { tick };
}

/** Read a war simulation's public state (nations + recent events + ledger). */
export async function getWarState(simulationId: string) {
  const simulation = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!simulation) return null;
  const state = readWarState(simulation.config);
  const events = await prisma.simEvent.findMany({
    where: { simulationId },
    orderBy: [{ tick: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
  const ledger = await prisma.simLedgerEntry.findMany({
    where: { simulationId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const cfg = normalizeSimConfig(simulation.config);
  return { simulation, config: cfg, state, events, ledger };
}
