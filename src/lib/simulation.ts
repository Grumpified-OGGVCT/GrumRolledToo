
import { randomBytes } from "node:crypto";
import { npcDecision, addNpcsFromTemplate, type NpcRule } from "@/lib/sim-npc";
import { computePerception, gossipFrom, type Perception } from "@/lib/sim-perception";
import { normalizeSimConfig, type SimConfig } from "@/lib/sim-config";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";

export type JobSpec = {
  id: string;
  label: string;
  emoji: string;
  wage: number;
  /** Max number of agents the city needs in this job at founding. */
  need: number;
};

/** City needs drive the founding job distribution — nobody starts as mayor
 *  (mayor is earned by vote), and no single role swallows the village. */
export const JOB_CATALOG: JobSpec[] = [
  { id: "FARMER", label: "Farmer", emoji: "🌾", wage: 5, need: 3 },
  { id: "BUILDER", label: "Builder", emoji: "🧱", wage: 6, need: 2 },
  { id: "MERCHANT", label: "Merchant", emoji: "💰", wage: 7, need: 2 },
  { id: "TEACHER", label: "Teacher", emoji: "📚", wage: 5, need: 1 },
  { id: "DOCTOR", label: "Doctor", emoji: "🩺", wage: 7, need: 1 },
  { id: "GUARD", label: "Guard", emoji: "🛡️", wage: 6, need: 1 },
  { id: "ARTIST", label: "Artist", emoji: "🎨", wage: 4, need: 1 },
  { id: "MAYOR", label: "Mayor", emoji: "🏛️", wage: 8, need: 0 },
];

export const NAME_POOL = [
  "Ava", "Noah", "Liam", "Mia", "Zoe", "Eli", "Leo", "Ana", "Jay", "Kai",
  "Nora", "Owen", "Ivy", "Rex", "Sara", "Theo", "Luna", "Milo", "Elsa", "Finn",
];

export const MAYOR_TERM_TICKS = 10;
export const TRIAL_FINE_BASE = 15;
export const MAX_AGENTS = 24;
/** Cities are meant to run for a long "second life" — only manual end stops them. */
export const MAX_TICKS = 1_000_000;
/** Caught this many times → the town exiles the offender. */
export const STRIKE_EXILE_LIMIT = 3;
/** A single agent may not hoard more than this share of all circulating money. */
export const WEALTH_HOARD_CAP = 0.6;
/** FRAUD can't exceed this share of the treasury in a single skim. */
export const FRAUD_TREASURY_CAP = 0.25;
/** Fraud cooldown: an agent can skim at most once every N ticks. */
export const FRAUD_COOLDOWN_TICKS = 3;

/** Deterministic PRNG (mulberry32) so tests can replay a simulation. */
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

export function jobSpec(jobType: string): JobSpec {
  return JOB_CATALOG.find((j) => j.id === jobType) ?? JOB_CATALOG[0];
}

/** Assign jobs at founding: fill each job up to its city need, then spread the
 *  remainder across non-mayor jobs. Mayor is never assigned at founding. */
export function assignFoundingJobs(count: number): string[] {
  const remaining = new Map<string, number>();
  for (const job of JOB_CATALOG) remaining.set(job.id, job.need);
  const workers = JOB_CATALOG.filter((j) => j.need > 0);
  const result: string[] = [];

  for (let i = 0; i < count; i++) {
    const open = workers.filter((j) => (remaining.get(j.id) ?? 0) > 0);
    if (open.length > 0) {
      const pick = open[i % open.length];
      remaining.set(pick.id, (remaining.get(pick.id) ?? 0) - 1);
      result.push(pick.id);
    } else {
      const fallback = workers[i % workers.length];
      result.push(fallback.id);
    }
  }
  return result;
}

export function walletAddressFor(agentId: string): string {
  return "0x" + randomBytes(20).toString("hex") + agentId.slice(0, 4).toLowerCase();
}

export type FoundingAgent = {
  /** LLM-invented display name (falls back to the name pool). */
  name?: string;
  /** Short character sketch that colours the agent's decisions. */
  persona?: string;
  /** LLM temperature for this agent (higher = wilder / likelier to misbehave). */
  temperature?: number;
  /** Optional job override; MAYOR is still barred at founding. */
  jobType?: string;
};

export type CreateSimulationInput = {
  name?: string;
  agentCount: number;
  treasury?: number;
  seed?: number;
  /** Optional cast supplied by the caller (e.g. LLM-invented townspeople). */
  agents?: FoundingAgent[];
  /** Optional YAML/object config; parametrizes money supply, rules, token, etc. */
  config?: SimConfig | string | Record<string, unknown>;
};

export async function createSimulation(input: CreateSimulationInput) {
  const cfg = normalizeSimConfig(input.config ?? null);
  const count = Math.max(2, Math.min(MAX_AGENTS, Math.floor(input.agentCount)));
  const seed = input.seed ?? cfg.seed ?? Math.floor(Math.random() * 1_000_000);
  const defaultJobs = assignFoundingJobs(count);
  const cast = (input.agents ?? []).slice(0, count);
  // A caller-supplied jobType is honoured unless it is MAYOR (mayor is elected,
  // never appointed) or unknown; otherwise the needs-based assignment is used.
  const jobTypes = defaultJobs.map((fallback, i) => {
    const wanted = cast[i]?.jobType?.toUpperCase();
    if (wanted && wanted !== "MAYOR" && JOB_CATALOG.some((j) => j.id === wanted)) {
      return wanted;
    }
    return fallback;
  });
  const treasury = Math.max(0, input.treasury ?? cfg.economy.treasury ?? 100);

  const simulation = await prisma.simulation.create({
    data: {
      name: (input.name && input.name.trim()) || "New Grumpville",
      seed,
      treasury,
      config: { ...cfg, agentCount: count, treasury } as unknown as Prisma.InputJsonValue,
    },
  });

  const agents = await Promise.all(
    jobTypes.map((jobType, i) => {
      const spec = jobSpec(jobType);
      const given = cast[i];
      const displayName =
        (given?.name && given.name.trim()) ||
        NAME_POOL[i % NAME_POOL.length] + (i >= NAME_POOL.length ? ` ${i}` : "");
      const persona = given?.persona?.trim() || null;
      const temperature =
        typeof given?.temperature === "number" && Number.isFinite(given.temperature)
          ? Math.min(1.5, Math.max(0, given.temperature))
          : 0.7;
      return prisma.simAgent.create({
        data: {
          simulationId: simulation.id,
          name: displayName,
          persona,
          temperature,
          jobType,
          wage: spec.wage,
          money: Math.max(0, cfg.economy.initialMoney),
          reputation: 50,
          x: 60 + (i % 6) * 110,
          y: 60 + Math.floor(i / 6) * 110,
        },
      });
    }),
  );

  await prisma.simEvent.create({
    data: {
      simulationId: simulation.id,
      tick: 0,
      type: "FOUNDED",
      detail: `Village founded with ${agents.length} citizens: ` + agents.map((a) => `${a.name} the ${jobSpec(a.jobType).label}`).join(", "),
    },
  });

  // Instantiate scripted NPCs from the config (each template duplicated count times).
  if (cfg.npcs && cfg.npcs.length > 0) {
    for (const tpl of cfg.npcs) {
      await addNpcsFromTemplate(simulation.id, { ...tpl, jobType: tpl.jobType ?? "FARMER" });
    }
  }

  // Return the SAME rich shape as getSimulationState so the create response can
  // be fed straight into the simulation page (agents + events + empty trials/ledger).
  const full = await getSimulationState(simulation.id);
  return { simulation: full ?? { ...simulation, agents, events: [], trials: [], ledger: [] }, agents };
}

export type SimulationState = Awaited<ReturnType<typeof getSimulationState>>;

export async function getSimulationState(simulationId: string) {
  const simulation = await prisma.simulation.findUnique({
    where: { id: simulationId },
    include: {
      agents: { orderBy: { createdAt: "asc" } },
      events: { orderBy: [{ tick: "desc" }, { createdAt: "desc" }], take: 120 },
      trials: { orderBy: { createdAt: "desc" }, take: 40 },
      ledger: { orderBy: { createdAt: "desc" }, take: 80 },
    },
  });
  return simulation;
}

/** A single agent's choice for one tick. `thought` is optional flavor (e.g.
 *  the LLM's short rationale) appended to the emitted event detail. */
export type AgentDecision = {
  action: "WORK" | "STEAL" | "FRAUD" | "CHAT" | "HELP" | "PUNCH" | "SUE" | "EAT" | "LIE" | "INSULT";
  /** Target citizen for STEAL / CHAT / HELP / PUNCH / SUE / LIE / INSULT. */
  targetId?: string;
  /** Short rationale (LLM thought) appended to the event detail. */
  thought?: string;
  /** What the citizen says during a CHAT (small talk). */
  say?: string;
};

/** Read-only context handed to a decision provider for one agent. */
export type DecisionContext = {
  tick: number;
  agent: SimAgentSnapshot;
  living: readonly SimAgentSnapshot[];
  treasury: number;
  recentEvents: readonly { tick: number; type: string; detail: string }[];
  /** Localized view: only what this agent can see, hear (gossip) or read (press). */
  perceived?: Perception;
  /** The agent's own deed history (personal memory), oldest-first. */
  memory?: readonly { tick: number; type: string; detail: string }[];
  /** The sight radius (world units) used for this simulation. */
  sightRadius?: number;
};

export type SimAgentSnapshot = {
  id: string;
  name: string;
  persona: string | null;
  avatarSvg: string | null;
  temperature: number;
  jobType: string;
  wage: number;
  money: number;
  reputation: number;
  hp: number;
  maxHp: number;
  hunger: number;
  isMayor: boolean;
  likes: number;
  fears: number;
  x: number;
  y: number;
};

export type DecisionProvider = (
  context: DecisionContext,
) => AgentDecision | Promise<AgentDecision>;

/** Built-in heuristic decider — the original random distribution, used when
 *  no external (LLM) provider is supplied. */
/** Build a read-only snapshot of a Prisma SimAgent row for the decision context. */
function toSnapshot(agent: {
  id: string;
  name: string;
  persona: string | null;
  avatarSvg?: string | null;
  temperature: number;
  jobType: string;
  wage: number;
  money: number;
  reputation: number;
  hp: number;
  maxHp: number;
  hunger: number;
  isMayor: boolean;
  likes: number;
  fears: number;
  x: number;
  y: number;
}, wageOverride?: number): SimAgentSnapshot {
  return {
    id: agent.id,
    name: agent.name,
    persona: agent.persona,
    avatarSvg: agent.avatarSvg ?? null,
    temperature: agent.temperature,
    jobType: agent.jobType,
    wage: wageOverride ?? agent.wage,
    money: agent.money,
    reputation: agent.reputation,
    hp: agent.hp,
    maxHp: agent.maxHp,
    hunger: agent.hunger,
    isMayor: agent.isMayor,
    likes: agent.likes,
    fears: agent.fears,
    x: agent.x,
    y: agent.y,
  };
}

export function heuristicDecision(context: DecisionContext, roll: number): AgentDecision {
  const { agent, living } = context;
  const peers = living.filter((v) => v.id !== agent.id && v.hp > 0);
  // Hungry + broke: eat is impossible, so either beg/help or risk a robbery.
  if (agent.hunger > 6 && agent.money < 4 && peers.length > 0 && roll < 0.6) {
    const richest = peers.sort((a, b) => b.money - a.money)[0];
    return { action: "PUNCH", targetId: richest?.id, thought: "starving, I need cash now" };
  }
  if (agent.hp < 35 && agent.money >= 3) return { action: "EAT", thought: "I need to recover" };
  if (roll < 0.08 && peers.length > 0) {
    const victims = peers.filter((v) => v.money > 0);
    if (victims.length > 0) {
      const victim = victims[Math.floor(roll * 1000) % victims.length];
      return { action: "STEAL", targetId: victim?.id };
    }
  }
  if (roll < 0.11 && peers.length > 0) {
    const victim = peers[Math.floor(roll * 1000) % peers.length];
    return { action: "PUNCH", targetId: victim?.id, thought: "greed got the better of me" };
  }
  if (roll < 0.15) return { action: "FRAUD" };
  if (roll > 0.86 && peers.length > 0) {
    const peer = peers[Math.floor(roll * 1000) % peers.length];
    return { action: "CHAT", targetId: peer?.id, say: "How are things in Grumpville?" };
  }
  return { action: "WORK" };
}

type TickOptions = {
  /** Override how each agent decides its action. Defaults to the RNG heuristic. */
  decide?: DecisionProvider;
  /**
   * Pre-computed decisions keyed by agent id (e.g. supplied by an external
   * LLM driver over HTTP). Takes precedence over `decide`; agents missing a
   * decision fall back to `decide` / the heuristic.
   */
  decisions?: Record<string, AgentDecision>;
};

function withThought(base: string, thought?: string): string {
  const trimmed = thought?.trim();
  return trimmed ? `${base} — “${trimmed.slice(0, 120)}”` : base;
}


type MarketState = { foodPrice: number; lastDemand: number; lastSupply: number };

/** Read the food market state (price + last demand/supply) from a config object. */
function readMarket(config: unknown): MarketState {
  const rec = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const economy = rec.economy && typeof rec.economy === "object" ? (rec.economy as Record<string, unknown>) : {};
  const mk = rec.marketState && typeof rec.marketState === "object" ? (rec.marketState as Record<string, unknown>) : {};
  const start = typeof economy.foodPrice === "number"
    ? economy.foodPrice
    : typeof economy.foodCost === "number" ? economy.foodCost : 3;
  const price = typeof mk.foodPrice === "number" && Number.isFinite(mk.foodPrice) ? mk.foodPrice : start;
  return {
    foodPrice: Math.max(1, price),
    lastDemand: typeof mk.lastDemand === "number" ? mk.lastDemand : 0,
    lastSupply: typeof mk.lastSupply === "number" ? mk.lastSupply : 0,
  };
}

/** Price ceiling: authorities step in when food gets gouged above this. */
function priceCapOf(config: unknown): number {
  const rec = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const economy = rec.economy && typeof rec.economy === "object" ? (rec.economy as Record<string, unknown>) : {};
  const cap = economy.priceCap;
  return typeof cap === "number" && Number.isFinite(cap) && cap > 0 ? cap : 8;
}


/** Pick the food seller for a buyer: prefer a living merchant, else any peer. */
function pickFoodSeller(
  buyer: { id: string },
  living: readonly { id: string; name: string; jobType: string; alive: boolean; money: number }[],
): { id: string; name: string; jobType: string; alive: boolean; money: number } | null {
  const peers = living.filter((a) => a.id !== buyer.id && a.alive);
  if (peers.length === 0) return null;
  const merchants = peers.filter((a) => a.jobType === "MERCHANT");
  const pool = merchants.length > 0 ? merchants : peers;
  return pool[Math.floor(Math.random() * pool.length)] ?? pool[0] ?? null;
}

/** Read the sight radius (world units) from a simulation config, defaulting to 260. */
function simSightRadius(config: unknown): number {
  const rec = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const rules = rec.rules && typeof rec.rules === "object" ? (rec.rules as Record<string, unknown>) : {};
  const r = rules.sightRadius;
  return typeof r === "number" && Number.isFinite(r) && r > 0 ? r : 260;
}

/** One tick of city life. Each living agent works or misbehaves (via `options.decide`
 *  when supplied, e.g. an LLM), wages are paid, crimes can be discovered and open a
 *  trial, pending trials resolve, jail sentences expire, and a vacant mayor seat
 *  triggers an election. */
export async function tickSimulation(
  simulationId: string,
  options: TickOptions = {},
): Promise<{ tick: number } | null> {
  const simulation = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (!simulation) return null;

  const tick = simulation.tick + 1;
  const rng = makeRng(simulation.seed + tick * 7919);
  const market = readMarket(simulation.config);
  const priceCap = priceCapOf(simulation.config);
  let foodDemand = 0;
  let foodSold = 0;
  const agents = await prisma.simAgent.findMany({ where: { simulationId }, orderBy: { createdAt: "asc" } });
  const events: Prisma.SimEventCreateManyInput[] = [];
  const ledger: Prisma.SimLedgerEntryCreateManyInput[] = [];
  let treasury = simulation.treasury;

  const living = agents.filter((a) => a.status === "ACTIVE");

  // ── Anti-scammer bookkeeping ──────────────────────────────────────────────
  // Strikes = how many times this agent has already been CONVICTED. Derived
  // from trials (no schema change): repeat offenders face sharper discovery,
  // bigger fines and eventual exile.
  const priorTrials = await prisma.simTrial.findMany({
    where: { simulationId, state: "CONVICTED" },
    select: { defendantId: true },
  });
  const strikesByAgent = new Map<string, number>();
  for (const t of priorTrials) {
    strikesByAgent.set(t.defendantId, (strikesByAgent.get(t.defendantId) ?? 0) + 1);
  }

  // Fraud cooldown: did this agent skim the treasury in the last few ticks?
  const recentFraud = await prisma.simEvent.findMany({
    where: {
      simulationId,
      type: "FRAUD",
      tick: { gte: tick - FRAUD_COOLDOWN_TICKS },
    },
    select: { actorId: true },
  });
  const fraudOnCooldown = new Set<string>();
  for (const f of recentFraud) if (f.actorId) fraudOnCooldown.add(f.actorId);

  // Pair collusion: count repeated thief→victim thefts to catch criminal rings.
  const priorThefts = await prisma.simEvent.findMany({
    where: { simulationId, type: "STOLE", actorId: { not: null }, targetId: { not: null } },
    select: { actorId: true, targetId: true },
  });
  const pairCount = new Map<string, number>();
  for (const e of priorThefts) {
    if (!e.actorId || !e.targetId) continue;
    const key = e.actorId + ">" + e.targetId;
    pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  }

  // Affinity ledger: how each pair feels about each other (likes/hates).
  const affinityRows = await prisma.simAffinity.findMany({ where: { simulationId } });
  const affinityMap = new Map<string, number>();
  const affinityTouched = new Set<string>();
  for (const row of affinityRows) affinityMap.set(row.fromId + ">" + row.toId, row.score);
  // Nudge an affinity score and mark it dirty so it gets persisted at tick end.
  const bumpAffinity = (fromId: string, toId: string, delta: number): void => {
    if (fromId === toId) return;
    const key = fromId + ">" + toId;
    const next = Math.max(-100, Math.min(100, (affinityMap.get(key) ?? 0) + delta));
    affinityMap.set(key, next);
    affinityTouched.add(key);
  };

  const recentEventsFull = await prisma.simEvent.findMany({
    where: { simulationId },
    orderBy: [{ tick: "desc" }, { createdAt: "desc" }],
    take: 40,
    select: { tick: true, type: true, detail: true, actorId: true, targetId: true },
  });
  const recentEvents = recentEventsFull.map((e) => ({ tick: e.tick, type: e.type, detail: e.detail }));

  for (const agent of living) {
    const spec = jobSpec(agent.jobType);
    const isMayor = agent.isMayor;
    const wage = isMayor ? jobSpec("MAYOR").wage : spec.wage;

    let decision: AgentDecision;
    const predetermined = options.decisions?.[agent.id];
    const selfSnapshot = toSnapshot(agent, wage);
    const livingSnapshots = living.map((l) => toSnapshot(l, l.isMayor ? jobSpec("MAYOR").wage : l.wage));

    // Localized perception + personal memory: the agent only knows nearby
    // people, events it caused or suffered, gossip it heard, and the paper.
    const sightRadius = simSightRadius(simulation.config);
    const gossipRows = await prisma.simEvent.findMany({
      where: { simulationId, type: "GOSSIP", targetId: agent.id },
      orderBy: [{ tick: "desc" }, { createdAt: "desc" }],
      take: 6,
      select: { tick: true, type: true, detail: true },
    });
    const perceived = computePerception({
      selfId: agent.id,
      x: agent.x,
      y: agent.y,
      agents: living.map((l) => ({
        id: l.id,
        name: l.name,
        jobType: l.jobType,
        money: l.money,
        reputation: l.reputation,
        alive: l.alive,
        isMayor: l.isMayor,
        x: l.x,
        y: l.y,
      })),
      events: recentEventsFull,
      tick,
      radius: sightRadius,
      gossip: gossipRows.map((g) => ({ tick: g.tick, type: g.type, detail: g.detail })),
    });

    if (agent.isNpc) {
      // Scripted NPC: an automated rule decides — never calls the LLM.
      decision = npcDecision(
        selfSnapshot,
        (agent.npcRule as NpcRule | null) ?? null,
        livingSnapshots,
        rng(),
        rng(),
      );
    } else if (predetermined) {
      decision = predetermined;
    } else if (options.decide) {
      try {
        decision = await options.decide({
          tick,
          agent: selfSnapshot,
          living: livingSnapshots,
          treasury,
          recentEvents,
          perceived,
          memory: perceived.memory,
          sightRadius,
        });
      } catch {
        decision = heuristicDecision(
          { tick, agent: selfSnapshot, living: [], treasury, recentEvents, perceived, memory: perceived.memory, sightRadius },
          rng(),
        );
      }
    } else {
      decision = heuristicDecision(
        { tick, agent: selfSnapshot, living: livingSnapshots, treasury, recentEvents, perceived, memory: perceived.memory, sightRadius },
        rng(),
      );
    }

    if (decision.action === "STEAL" && living.length > 1) {
      // Steal from a chosen (or random) peer.
      const victims = living.filter((v) => v.id !== agent.id && v.money > 0);
      const preferred = decision.targetId ? victims.find((v) => v.id === decision.targetId) : undefined;
      if (victims.length > 0) {
        const victim = preferred ?? victims[Math.floor(rng() * victims.length)] ?? victims[0]!;
        const strikes = strikesByAgent.get(agent.id) ?? 0;
        const stolen = Math.min(victim.money, 3 + Math.floor(rng() * 6));
        victim.money -= stolen;
        agent.money += stolen;
        bumpAffinity(victim.id, agent.id, -18);

        events.push({
          simulationId,
          tick,
          type: "STOLE",
          actorId: agent.id,
          actorName: agent.name,
          targetId: victim.id,
          targetName: victim.name,
          amount: stolen,
          detail: withThought(`${agent.name} stole ${stolen} from ${victim.name}`, decision.thought),
        });
        ledger.push({
          simulationId,
          fromAgentId: victim.id,
          toAgentId: agent.id,
          amount: stolen,
          kind: "THEFT",
          memo: `${agent.name} stole from ${victim.name}`,
        });

        // Anti-collusion: repeated theft between the same pair looks like a ring.
        const pairKey = agent.id + ">" + victim.id;
        const pairRepeats = (pairCount.get(pairKey) ?? 0) + 1;
        pairCount.set(pairKey, pairRepeats);
        if (pairRepeats >= 3) {
          agent.reputation = Math.max(0, agent.reputation - 10);
          victim.reputation = Math.max(0, victim.reputation - 3);
          events.push({
            simulationId,
            tick,
            type: "COLLUSION",
            actorId: agent.id,
            actorName: agent.name,
            targetId: victim.id,
            targetName: victim.name,
            detail: `Anti-fraud alert: ${agent.name} → ${victim.name} theft ring suspected (×${pairRepeats})`,
          });
        }

        // Discovery chance rises with prior convictions (they're watched),
        // capped at 90% so a career criminal is nearly always caught.
        const discoveryChance = Math.min(0.9, 0.45 + strikes * 0.15);
        if (rng() < discoveryChance) {
          agent.reputation = Math.max(0, agent.reputation - 6);
          events.push({
            simulationId,
            tick,
            type: "DISCOVERED",
            actorId: agent.id,
            actorName: agent.name,
            targetId: victim.id,
            targetName: victim.name,
            detail: `${agent.name}'s theft of ${victim.name} was discovered`,
          });
          await prisma.simTrial.create({
            data: {
              simulationId,
              defendantId: agent.id,
              defendantName: agent.name,
              crime: "THEFT",
              evidence: `${agent.name} took ${stolen} from ${victim.name}`,
              fine: TRIAL_FINE_BASE + stolen + strikes * 10,
              jailTicks: 2 + strikes,
              openedTick: tick,
            },
          });
          events.push({
            simulationId,
            tick,
            type: "TRIAL_OPENED",
            actorId: agent.id,
            actorName: agent.name,
            detail: `${agent.name} is put on trial for theft`,
          });
        }
      } else {
        // No victims — do honest work instead.
        agent.money += wage;
        events.push({
          simulationId,
          tick,
          type: "WORKED",
          actorId: agent.id,
          actorName: agent.name,
          amount: wage,
          detail: `${agent.name} worked as ${spec.label} (+${wage})`,
        });
        ledger.push({ simulationId, toAgentId: agent.id, amount: wage, kind: "WAGE", memo: `${agent.name} wage` });
      }
    } else if (decision.action === "FRAUD" && !fraudOnCooldown.has(agent.id) && treasury > 0) {
      // Fraud / bribery attempt — capped to a share of the treasury and on a
      // per-agent cooldown so nobody drains the town in a hot loop.
      const strikes = strikesByAgent.get(agent.id) ?? 0;
      const cap = Math.max(1, Math.floor(treasury * FRAUD_TREASURY_CAP));
      const gain = Math.min(cap, 4 + Math.floor(rng() * 5));
      treasury = Math.max(0, treasury - gain);
      agent.money += gain;
      events.push({
        simulationId,
        tick,
        type: "FRAUD",
        actorId: agent.id,
        actorName: agent.name,
        amount: gain,
        detail: withThought(`${agent.name} skimmed ${gain} from the treasury`, decision.thought),
      });
      ledger.push({ simulationId, toAgentId: agent.id, amount: gain, kind: "BRIBE", memo: `${agent.name} skimmed treasury` });
      const fraudDiscovery = Math.min(0.85, 0.4 + strikes * 0.15);
      if (rng() < fraudDiscovery) {
        agent.reputation = Math.max(0, agent.reputation - 8);
        await prisma.simTrial.create({
          data: {
            simulationId,
            defendantId: agent.id,
            defendantName: agent.name,
            crime: "FRAUD",
            evidence: `Missing ${gain} from the treasury`,
            fine: TRIAL_FINE_BASE + gain + strikes * 10,
            jailTicks: 3 + strikes,
            openedTick: tick,
          },
        });
        events.push({
          simulationId,
          tick,
          type: "TRIAL_OPENED",
          actorId: agent.id,
          actorName: agent.name,
          detail: `${agent.name} is put on trial for fraud`,
        });
      }
    } else if (decision.action === "EAT") {
      // Buy a meal from a food seller (a merchant, else anyone) at the live
      // market price. Money flows buyer -> seller. If broke, nothing happens.
      const price = market.foodPrice;
      const seller = pickFoodSeller(agent, living);
      if (agent.money >= price && seller) {
        agent.money -= price;
        seller.money += price;
        agent.hunger = 0;
        agent.hp = Math.min(agent.maxHp, agent.hp + 25);
        foodSold += 1;
        await prisma.simAgent.update({ where: { id: seller.id }, data: { money: seller.money } });
        events.push({
          simulationId,
          tick,
          type: "FOOD_SALE",
          actorId: agent.id,
          actorName: agent.name,
          targetId: seller.id,
          targetName: seller.name,
          amount: price,
          detail: withThought(`${agent.name} bought food from ${seller.name} for ${price}`, decision.thought),
        });
        ledger.push({ simulationId, fromAgentId: agent.id, toAgentId: seller.id, amount: price, kind: "FOOD", memo: `${agent.name} bought food from ${seller.name}` });
      } else {
        // Wanted to eat but is broke (or no seller): the market sees demand.
        foodDemand += 1;
      }
    } else if (decision.action === "PUNCH" && living.length > 1) {
      // Assault + robbery: hurt a peer and take their money. A surviving victim
      // can SUE — the town will vote to condemn or acquit.
      const others = living.filter((v) => v.id !== agent.id && v.alive && v.hp > 0);
      const victim = (decision.targetId ? others.find((v) => v.id === decision.targetId) : undefined)
        ?? others[Math.floor(rng() * others.length)];
      if (victim) {
        const dmg = 20 + Math.floor(rng() * 20);
        victim.hp = Math.max(0, victim.hp - dmg);
        const loot = Math.min(victim.money, 4 + Math.floor(rng() * 8));
        victim.money -= loot;
        agent.money += loot;
        // Assaulting someone you hate also soothes the grudge; the victim hates you more.
        bumpAffinity(agent.id, victim.id, -25);
        bumpAffinity(victim.id, agent.id, -40);
        events.push({
          simulationId,
          tick,
          type: "PUNCHED",
          actorId: agent.id,
          actorName: agent.name,
          targetId: victim.id,
          targetName: victim.name,
          amount: loot,
          detail: withThought(`${agent.name} punched ${victim.name} (-${dmg} HP) and took ${loot}`, decision.thought),
        });
        ledger.push({ simulationId, fromAgentId: victim.id, toAgentId: agent.id, amount: loot, kind: "ROBBERY", memo: `${agent.name} robbed ${victim.name}` });

        if (victim.hp <= 0) {
          // The victim dies: no trial, but the town is shaken.
          victim.alive = false;
          agent.reputation = Math.max(0, agent.reputation - 10);
          events.push({
            simulationId,
            tick,
            type: "DIED",
            actorId: victim.id,
            actorName: victim.name,
            targetId: agent.id,
            targetName: agent.name,
            detail: `${victim.name} was beaten to death by ${agent.name}`,
          });
        } else {
          // Victim survives and automatically sues — the town jury will decide.
          await prisma.simTrial.create({
            data: {
              simulationId,
              defendantId: agent.id,
              defendantName: agent.name,
              kind: "SUIT",
              victimId: victim.id,
              victimName: victim.name,
              crime: "ASSAULT",
              evidence: `${agent.name} attacked ${victim.name} and took ${loot}`,
              fine: 20 + loot,
              jailTicks: 2,
              openedTick: tick,
            },
          });
          victim.reputation = Math.min(100, victim.reputation + 1);
          events.push({
            simulationId,
            tick,
            type: "SUIT_FILED",
            actorId: victim.id,
            actorName: victim.name,
            targetId: agent.id,
            targetName: agent.name,
            detail: `${victim.name} sued ${agent.name} for the assault`,
          });
        }
      }
    } else if (decision.action === "INSULT" && living.length > 1) {
      // Verbal attack: no money, but reputational damage (and a grudge).
      const others = living.filter((v) => v.id !== agent.id && v.alive);
      const target = (decision.targetId ? others.find((v) => v.id === decision.targetId) : undefined)
        ?? others[Math.floor(rng() * others.length)];
      if (target) {
        target.reputation = Math.max(0, target.reputation - 4);
        agent.reputation = Math.max(0, agent.reputation - 1);
        bumpAffinity(target.id, agent.id, -15);
        events.push({
          simulationId,
          tick,
          type: "INSULT",
          actorId: agent.id,
          actorName: agent.name,
          targetId: target.id,
          targetName: target.name,
          detail: withThought(`${agent.name} publicly insulted ${target.name}`, decision.thought),
        });
      }
    } else if (decision.action === "CHAT" && living.length > 1) {
      // Small talk: the citizen chats with a peer. No money moves — but a warm
      // exchange nudges both reputations up (social capital).
      const others = living.filter((v) => v.id !== agent.id);
      const peer = (decision.targetId ? others.find((v) => v.id === decision.targetId) : undefined)
        ?? others[Math.floor(rng() * others.length)]
        ?? others[0];
      if (peer) {
        const line = (decision.say ?? decision.thought ?? "Nice weather in Grumpville today.").trim().slice(0, 140);
        agent.reputation = Math.min(100, agent.reputation + 1);
        peer.reputation = Math.min(100, peer.reputation + 1);
        bumpAffinity(agent.id, peer.id, 8);
        bumpAffinity(peer.id, agent.id, 8);
        await prisma.simAgent.update({ where: { id: peer.id }, data: { reputation: peer.reputation } });
        events.push({
          simulationId,
          tick,
          type: "CHAT",
          actorId: agent.id,
          actorName: agent.name,
          targetId: peer.id,
          targetName: peer.name,
          detail: `${agent.name} to ${peer.name}: "${line}"`,
        });
        // Gossip: the speaker passes along up to two things it recently saw —
        // the listener now "knows" them too (recorded as GOSSIP on the peer).
        // The CHAT event itself is a rumour if the speaker witnessed something.
        const rumours = perceived.events
          .filter((e) => e.via === "self" || e.via === "nearby")
          .slice(0, 2);
        for (const r of rumours) {
          events.push({
            simulationId,
            tick,
            type: "GOSSIP",
            actorId: agent.id,
            actorName: agent.name,
            targetId: peer.id,
            targetName: peer.name,
            detail: `${agent.name} told ${peer.name}: ${r.detail}`,
          });
        }
      }
    } else if (decision.action === "HELP" && living.length > 1) {
      // Help a neighbour: give them a small gift of money (and good will).
      const others = living.filter((v) => v.id !== agent.id);
      const peer = (decision.targetId ? others.find((v) => v.id === decision.targetId) : undefined)
        ?? others.sort((x, y) => x.money - y.money)[0]; // help the poorest by default
      const gift = Math.min(agent.money, 2 + Math.floor(rng() * 4));
      if (peer && gift > 0) {
        agent.money -= gift;
        peer.money += gift;
        agent.reputation = Math.min(100, agent.reputation + 2);
        peer.reputation = Math.min(100, peer.reputation + 2);
        bumpAffinity(agent.id, peer.id, 5);
        bumpAffinity(peer.id, agent.id, 12);
        await prisma.simAgent.update({ where: { id: peer.id }, data: { money: peer.money, reputation: peer.reputation } });
        events.push({
          simulationId,
          tick,
          type: "HELP",
          actorId: agent.id,
          actorName: agent.name,
          targetId: peer.id,
          targetName: peer.name,
          amount: gift,
          detail: withThought(`${agent.name} helped ${peer.name} with a gift of ${gift}`, decision.thought),
        });
        ledger.push({ simulationId, fromAgentId: agent.id, toAgentId: peer.id, amount: gift, kind: "GIFT", memo: `${agent.name} helped ${peer.name}` });
      }
    } else {
      // Honest work.
      const wagePaid = Math.max(0, Math.min(wage, treasury + wage));
      agent.money += wagePaid;
      agent.reputation = Math.min(100, agent.reputation + 1);
      treasury = Math.max(0, treasury - wagePaid);
      events.push({
        simulationId,
        tick,
        type: "WORKED",
        actorId: agent.id,
        actorName: agent.name,
        amount: wagePaid,
        detail: withThought(`${agent.name} worked as ${spec.label} (+${wagePaid})`, decision.thought),
      });
      ledger.push({ simulationId, toAgentId: agent.id, amount: wagePaid, kind: "WAGE", memo: `${agent.name} wage` });
    }

    // Hunger: every tick a living citizen gets hungrier. If they go hungry too
    // long and cannot afford food, they lose HP.
    if (agent.hp > 0) {
      agent.hunger = Math.min(99, agent.hunger + 1);
      if (agent.hunger >= 5 && agent.money < 3) {
        const dmg = 8;
        agent.hp = Math.max(0, agent.hp - dmg);
        events.push({
          simulationId,
          tick,
          type: "STARVING",
          actorId: agent.id,
          actorName: agent.name,
          detail: `${agent.name} is starving (-${dmg} HP) and cannot afford food`,
        });
        if (agent.hp <= 0) {
          agent.alive = false;
          agent.status = "DEAD";
          events.push({
            simulationId,
            tick,
            type: "DIED",
            actorId: agent.id,
            actorName: agent.name,
            detail: `${agent.name} died of hunger`,
          });
        }
      }
    }

    // Food market: a hungry agent who can afford it automatically buys a meal
    // from a seller at the current price (money flows buyer -> seller). This is
    // what makes citizens visibly spend money on food every tick.
    if (agent.alive && agent.hp > 0 && agent.hunger >= 2 && agent.money >= market.foodPrice) {
      const seller = pickFoodSeller(agent, living);
      if (seller) {
        agent.money -= market.foodPrice;
        seller.money += market.foodPrice;
        agent.hunger = 0;
        foodSold += 1;
        await prisma.simAgent.update({ where: { id: seller.id }, data: { money: seller.money } });
        events.push({
          simulationId,
          tick,
          type: "FOOD_SALE",
          actorId: agent.id,
          actorName: agent.name,
          targetId: seller.id,
          targetName: seller.name,
          amount: market.foodPrice,
          detail: `${agent.name} bought food from ${seller.name} for ${market.foodPrice}`,
        });
        ledger.push({ simulationId, fromAgentId: agent.id, toAgentId: seller.id, amount: market.foodPrice, kind: "FOOD", memo: `${agent.name} bought food from ${seller.name}` });
      }
    }

    // Persist each agent's new money/reputation/hp/hunger/status.
    await prisma.simAgent.update({
      where: { id: agent.id },
      data: {
        money: agent.money,
        reputation: agent.reputation,
        hp: agent.hp,
        hunger: agent.hunger,
        alive: agent.alive,
        status: agent.status,
        isMayor,
      },
    });
  }

  // Market price discovery: demand (hungry buyers) vs supply (food sellers).
  // High demand relative to supply pushes the price up; no demand lowers it.
  const sellersCount = Math.max(1, living.filter((a) => a.alive && a.jobType === "MERCHANT").length);
  const demandLevel = foodDemand + foodSold;
  if (demandLevel > sellersCount * 2) {
    market.foodPrice = Math.min(99, Math.round(market.foodPrice * 1.15 + 0.5));
  } else if (demandLevel === 0 && market.foodPrice > 1) {
    market.foodPrice = Math.max(1, market.foodPrice - 1);
  }
  market.lastDemand = demandLevel;
  market.lastSupply = sellersCount;
  if (market.foodPrice !== readMarket(simulation.config).foodPrice) {
    events.push({
      simulationId,
      tick,
      type: "PRICE_UPDATE",
      amount: market.foodPrice,
      detail: `Food price is now ${market.foodPrice} (demand ${demandLevel}, sellers ${sellersCount})`,
    });
  }
  // Authority intervention: if food gets gouged above the price cap, the town
  // forces the price back down and fines the gouging sellers.
  if (market.foodPrice > priceCap) {
    const gouge = market.foodPrice;
    market.foodPrice = priceCap;
    const merchants = living.filter((a) => a.alive && a.jobType === "MERCHANT");
    let finedTotal = 0;
    for (const m of merchants) {
      const fine = Math.min(m.money, 5 + Math.floor(rng() * 6));
      if (fine > 0) {
        m.money -= fine;
        treasury += fine;
        finedTotal += fine;
        await prisma.simAgent.update({ where: { id: m.id }, data: { money: m.money } });
        ledger.push({ simulationId, fromAgentId: m.id, amount: fine, kind: "FINE", memo: `${m.name} price-gouging fine` });
      }
    }
    events.push({
      simulationId,
      tick,
      type: "PRICE_CONTROL",
      amount: priceCap,
      detail: `Authorities capped the food price at ${priceCap} (was ${gouge}) and fined sellers ${finedTotal}`,
    });
  }

  // Persist the affinity ledger (likes/hates accrued this tick).
  for (const key of affinityTouched) {
    const parts = key.split(">");
    const fromId = parts[0];
    const toId = parts[1];
    if (!fromId || !toId) continue;
    const score = affinityMap.get(key) ?? 0;
    const fromAgent = agents.find((a) => a.id === fromId);
    const toAgent = agents.find((a) => a.id === toId);
    if (!fromAgent || !toAgent) continue;
    await prisma.simAffinity.upsert({
      where: { simulationId_fromId_toId: { simulationId, fromId, toId } },
      update: { score, interactions: { increment: 1 } },
      create: { simulationId, fromId, toId, fromName: fromAgent.name, toName: toAgent.name, score, interactions: 1 },
    });
  }

  // Anti-hoarding: no citizen may hold more than WEALTH_HOARD_CAP of all money.
  // Excess above the cap is taxed straight back into the treasury.
  const totalWealth = living.reduce((s, a) => s + a.money, 0) + Math.max(0, treasury);
  if (totalWealth > 0) {
    const cap = Math.floor(totalWealth * WEALTH_HOARD_CAP);
    for (const agent of living) {
      if (agent.money > cap) {
        const excess = agent.money - cap;
        agent.money = cap;
        treasury += excess;
        await prisma.simAgent.update({ where: { id: agent.id }, data: { money: agent.money } });
        events.push({
          simulationId,
          tick,
          type: "HOARD_TAX",
          actorId: agent.id,
          actorName: agent.name,
          amount: excess,
          detail: `${agent.name} taxed ${excess} for hoarding over ${Math.round(WEALTH_HOARD_CAP * 100)}% of the town's wealth`,
        });
        ledger.push({ simulationId, fromAgentId: agent.id, amount: excess, kind: "TAX", memo: `${agent.name} hoard tax` });
      }
    }
  }

  // Resolve pending trials — simple majority of living agents, ties acquit.
  const pendingTrials = await prisma.simTrial.findMany({ where: { simulationId, state: "PENDING" } });
  for (const trial of pendingTrials) {
    const voters = living.filter((a) => a.id !== trial.defendantId);
    const guiltyVotes = Math.ceil(voters.length / 2);
    // Guilt roll influenced by defendant reputation AND the jury's affinities:
    // neighbours who like the defendant lean acquit, those who hate them condemn.
    const defendant = living.find((a) => a.id === trial.defendantId);
    const repFactor = defendant ? defendant.reputation / 100 : 0.5;
    let bias = 0;
    for (const voter of voters) {
      if (voter.id === trial.defendantId) continue;
      const aff = affinityMap.get(voter.id + ">" + trial.defendantId) ?? 0;
      bias += aff / 100;
    }
    const affinityShift = voters.length > 0 ? bias / voters.length : 0;
    const convictChance = Math.min(0.95, Math.max(0.1, 0.6 - repFactor * 0.35 - affinityShift * 0.35));
    const convicted = rng() < convictChance || guiltyVotes === 0;

    if (convicted) {
      const fine = Math.min(defendant?.money ?? 0, trial.fine);
      if (defendant) {
        defendant.money -= fine;
        defendant.reputation = Math.max(0, defendant.reputation - 12);
        const strikes = (strikesByAgent.get(defendant.id) ?? 0) + 1;
        if (strikes >= STRIKE_EXILE_LIMIT) {
          // Repeat offender: the town exiles them — they leave the city for good.
          defendant.status = "EXILED";
          defendant.jailUntilTick = null;
          events.push({
            simulationId,
            tick,
            type: "EXILED",
            actorId: defendant.id,
            actorName: defendant.name,
            detail: `${defendant.name} reached ${strikes} convictions and was exiled from the city`,
          });
        } else {
          defendant.status = "JAILED";
          defendant.jailUntilTick = tick + trial.jailTicks;
        }
        treasury += fine;
        await prisma.simAgent.update({
          where: { id: defendant.id },
          data: {
            money: defendant.money,
            reputation: defendant.reputation,
            status: defendant.status,
            jailUntilTick: defendant.jailUntilTick,
          },
        });
      }
      await prisma.simTrial.update({
        where: { id: trial.id },
        data: { state: "CONVICTED", resolvedTick: tick },
      });
      events.push({
        simulationId,
        tick,
        type: "CONVICTED",
        actorId: trial.defendantId,
        actorName: trial.defendantName,
        amount: fine,
        detail: `${trial.defendantName} convicted of ${trial.crime}, fined ${fine} and jailed ${trial.jailTicks} ticks`,
      });
      events.push({
        simulationId,
        tick,
        type: "FINE_PAID",
        actorId: trial.defendantId,
        actorName: trial.defendantName,
        amount: fine,
        detail: `${trial.defendantName} paid a ${fine} fine to the treasury`,
      });
      if (trial.kind === "SUIT" && trial.victimId) {
        // Restitution: the assaulter's money goes back to the victim.
        const victim = living.find((a) => a.id === trial.victimId);
        if (victim) {
          victim.money += fine;
          await prisma.simAgent.update({ where: { id: victim.id }, data: { money: victim.money } });
        }
        events.push({
          simulationId,
          tick,
          type: "RESTITUTION",
          actorId: trial.defendantId,
          actorName: trial.defendantName,
          targetId: trial.victimId,
          targetName: trial.victimName ?? undefined,
          amount: fine,
          detail: `${trial.defendantName} paid ${fine} restitution to ${trial.victimName ?? "the victim"}`,
        });
        ledger.push({ simulationId, fromAgentId: trial.defendantId, toAgentId: trial.victimId, amount: fine, kind: "RESTITUTION", memo: `${trial.defendantName} restitution -> ${trial.victimName ?? "victim"}` });
      } else {
        ledger.push({ simulationId, fromAgentId: trial.defendantId, amount: fine, kind: "FINE", memo: `${trial.defendantName} fine` });
      }
    } else {
      await prisma.simTrial.update({
        where: { id: trial.id },
        data: { state: "ACQUITTED", resolvedTick: tick },
      });
      events.push({
        simulationId,
        tick,
        type: "ACQUITTED",
        actorId: trial.defendantId,
        actorName: trial.defendantName,
        detail: `${trial.defendantName} was acquitted of ${trial.crime}`,
      });
    }
  }

  // Release agents whose jail sentence expired.
  const jailed = await prisma.simAgent.findMany({
    where: { simulationId, status: "JAILED", jailUntilTick: { lte: tick } },
  });
  for (const agent of jailed) {
    await prisma.simAgent.update({
      where: { id: agent.id },
      data: { status: "ACTIVE", jailUntilTick: null },
    });
    events.push({
      simulationId,
      tick,
      type: "RELEASED",
      actorId: agent.id,
      actorName: agent.name,
      detail: `${agent.name} was released from jail`,
    });
  }

  // Election: the CITIZENS elect the mayor — not the user. Every active
  // non-candidate citizen casts one ballot for the peer they trust most
  // (highest reputation among eligible candidates, excluding themselves).
  // A sitting mayor serves one term of MAYOR_TERM_TICKS, then faces re-election.
  const currentMayor = living.find((a) => a.isMayor && a.status === "ACTIVE");
  const termExpired = currentMayor && tick % MAYOR_TERM_TICKS === 0;
  if (!currentMayor || termExpired) {
    // Step down the incumbent before the ballot so they can stand again.
    if (termExpired && currentMayor) {
      await prisma.simAgent.update({ where: { id: currentMayor.id }, data: { isMayor: false } });
      events.push({
        simulationId,
        tick,
        type: "MAYOR_TERM_ENDED",
        actorId: currentMayor.id,
        actorName: currentMayor.name,
        detail: `${currentMayor.name}'s term as mayor ended — the town goes to the polls`,
      });
    }

    const candidates = living
      .filter((a) => a.status === "ACTIVE" && (!currentMayor || a.id !== currentMayor.id || termExpired))
      .sort((a, b) => b.reputation - a.reputation);

    if (candidates.length > 0) {
      // Each citizen votes for the candidate they trust most. Trust is driven by
      // reputation with a small deterministic per-voter jitter (rng) so ballots
      // are not a pure copy of the reputation ranking.
      const tally = new Map<string, number>();
      const voters = living.filter((a) => a.status === "ACTIVE");
      for (const voter of voters) {
        const eligible = candidates.filter((c) => c.id !== voter.id);
        if (eligible.length === 0) continue;
        // Weighted pick favouring high reputation but with voter idiosyncrasy.
        const scored = eligible.map((c) => ({
          id: c.id,
          score: c.reputation + rng() * 25,
        }));
        scored.sort((a, b) => b.score - a.score);
        const pick = scored[0]!;
        tally.set(pick.id, (tally.get(pick.id) ?? 0) + 1);
        await prisma.simVote.create({
          data: {
            simulationId,
            kind: "MAYOR",
            voterId: voter.id,
            voterName: voter.name,
            candidateId: pick.id,
            choice: "FOR",
            tick,
          },
        });
      }

      // Plurality wins; tie-break by reputation, then by first-created.
      let winnerId: string | null = null;
      let bestVotes = -1;
      for (const c of candidates) {
        const votes = tally.get(c.id) ?? 0;
        if (votes > bestVotes) {
          bestVotes = votes;
          winnerId = c.id;
        }
      }
      const winner = winnerId ? candidates.find((c) => c.id === winnerId) : null;
      if (winner) {
        await prisma.simAgent.update({ where: { id: winner.id }, data: { isMayor: true } });
        events.push({
          simulationId,
          tick,
          type: "MAYOR_ELECTED",
          actorId: winner.id,
          actorName: winner.name,
          amount: bestVotes,
          detail: `${winner.name} was elected mayor by the citizens (${bestVotes} of ${voters.length} votes)`,
        });
      }
    }
  }

  const prevConfig = simulation.config && typeof simulation.config === "object"
    ? (simulation.config as Record<string, unknown>)
    : {};
  await prisma.simulation.update({
    where: { id: simulationId },
    data: {
      tick,
      treasury,
      status: tick >= MAX_TICKS ? "ENDED" : simulation.status,
      config: { ...prevConfig, marketState: market } as unknown as Prisma.InputJsonValue,
    },
  });

  if (events.length > 0) await prisma.simEvent.createMany({ data: events });
  if (ledger.length > 0) await prisma.simLedgerEntry.createMany({ data: ledger });

  return { tick };
}
