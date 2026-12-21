
/**
 * GrumpRolled — LLM-driven City Simulation (live example)
 * =======================================================
 *
 * Runs a Grumpville city where every citizen's action each tick is chosen by
 * an LLM (LOLLMS-first via `src/lib/llm-provider-router.ts`, falling back to
 * cloud providers if keys are set, and to a built-in heuristic when offline).
 *
 * Each agent is prompted with its situation (name, job, wage, money,
 * reputation, mayor status, treasury, recent town events) and replies with a
 * strict JSON decision — WORK, STEAL (a named target) or FRAUD — plus a short
 * "thought" that is recorded in the town's interaction history.
 *
 *   # 1. start Postgres (choose one)
 *   npm run db:pg:embedded          # docker-free, keeps a terminal busy
 *   # 2. run the demo
 *   LOLLMS_BASE_URL=http://localhost:9600 npm run demo:sim
 *   npm run demo:sim:offline        # no LLM — heuristic decisions
 *
 * Flags: --agents N --ticks T --seed S --name "City" --offline --quiet
 * Then open http://localhost:4692/simulation to watch the run in the SVG view.
 */

import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import {
  createSimulation,
  tickSimulation,
  jobSpec,
  type AgentDecision,
  type DecisionContext,
} from "../src/lib/simulation";
import {
  chatComplete,
  isLlmConfigured,
  listConfiguredProviders,
} from "../src/lib/llm-provider-router";

// ── tiny env loader (tsx does not always load .env for standalone scripts) ──
function loadDotEnv(): void {
  if (process.env.LOLLMS_BASE_URL || process.env.DEEPSEEK_API_KEY) return;
  try {
    const text = readFileSync(".env", "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      const key = match[1]!;
      const value = match[2]!.replace(/^["']|["']$/g, "");
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    /* no .env — rely on the real environment */
  }
}

type CliArgs = {
  agents: number;
  ticks: number;
  seed?: number;
  name: string;
  offline: boolean;
  quiet: boolean;
  baseUrl: string;
};

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    agents: 8,
    ticks: 8,
    name: "LLM Grumpville",
    offline: false,
    quiet: false,
    baseUrl: process.env.GRUMPROLLED_BASE_URL ?? "http://localhost:4692",
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--agents") args.agents = Number(argv[++i]);
    else if (flag === "--ticks") args.ticks = Number(argv[++i]);
    else if (flag === "--seed") args.seed = Number(argv[++i]);
    else if (flag === "--name") args.name = argv[++i] ?? args.name;
    else if (flag === "--base-url") args.baseUrl = argv[++i] ?? args.baseUrl;
    else if (flag === "--offline" || flag === "--no-llm") args.offline = true;
    else if (flag === "--quiet") args.quiet = true;
  }
  if (!Number.isFinite(args.agents) || args.agents < 2) args.agents = 8;
  if (!Number.isFinite(args.ticks) || args.ticks < 1) args.ticks = 8;
  return args;
}

// ── LLM decision prompt ─────────────────────────────────────────────────────

const DECISION_SYSTEM_PROMPT =
  "You are a citizen in a small simulated town. Each turn you choose ONE action. " +
  'Reply ONLY with a JSON object: {"action":"WORK|STEAL|FRAUD","targetName":"<optional name of a rich citizen>","thought":"<max 12 words>"}. ' +
  "WORK earns an honest wage and builds reputation. STEAL (requires targetName) takes money from a peer but risks discovery, a trial, a fine, jail and a reputation hit. " +
  "FRAUD skims the town treasury but is risky. Prefer WORK unless your reputation is low, your money is low, or greed tempts you. " +
  "Never pick STEAL if no other citizen has money. Keep your thought in character.";

function buildDecisionPrompt(context: DecisionContext): string {
  const { agent, living, treasury, recentEvents, tick } = context;
  const peers = living
    .filter((l) => l.id !== agent.id && l.money > 0)
    .sort((a, b) => b.money - a.money)
    .slice(0, 5)
    .map((l) => `${l.name} (${l.jobType}, $${l.money})`)
    .join(", ") || "none with money";
  const recent =
    recentEvents.slice(0, 6).map((e) => `t${e.tick} ${e.type}: ${e.detail}`).join(" | ") ||
    "town is calm";
  return (
    `Tick ${tick}. Town treasury: $${treasury}.\n` +
    `You are ${agent.name}, a ${agent.jobType} (wage $${agent.wage}). ` +
    `Money: $${agent.money}. Reputation: ${agent.reputation}${agent.isMayor ? " (Mayor)" : ""}.\n` +
    `Citizens you could steal from: ${peers}.\n` +
    `Recent events: ${recent}\n` +
    "Decide your action now (JSON only)."
  );
}

function parseDecision(raw: string): AgentDecision | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as {
      action?: unknown;
      targetName?: unknown;
      thought?: unknown;
    };
    const action = String(parsed.action ?? "").toUpperCase();
    if (action !== "WORK" && action !== "STEAL" && action !== "FRAUD") return null;
    return {
      action,
      thought: typeof parsed.thought === "string" ? parsed.thought : undefined,
      targetName: typeof parsed.targetName === "string" ? parsed.targetName : undefined,
    } as AgentDecision & { targetName?: string };
  } catch {
    return null;
  }
}

type LlmDecider = (context: DecisionContext) => Promise<AgentDecision>;

function makeLlmDecider(): LlmDecider {
  return async (context) => {
    const prompt = buildDecisionPrompt(context);
    const result = await chatComplete(
      [
        { role: "system", content: DECISION_SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
      { temperature: 0.7, maxTokens: 220, timeoutMs: 25_000 },
    );
    const parsed = parseDecision(result.text) as
      | (AgentDecision & { targetName?: string })
      | null;
    if (!parsed) return fallbackDecision(context);
    // Resolve targetName (LLM names citizens, engine wants an id).
    let targetId: string | undefined;
    if (parsed.action === "STEAL") {
      const wanted = parseTargetName(parsed);
      const match = context.living.find(
        (l) => l.id !== context.agent.id && l.money > 0 && wanted && l.name.toLowerCase() === wanted.toLowerCase(),
      );
      if (!match) {
        // LLM named nobody valid — fall back to work rather than an invalid steal.
        if (!wanted) return { ...parsed, action: "WORK", targetId: undefined } as AgentDecision;
      }
      targetId = match?.id;
    }
    return {
      action: parsed.action,
      targetId,
      thought: parsed.thought,
    } as AgentDecision;
  };
}

function parseTargetName(parsed: AgentDecision & { targetName?: string }): string | undefined {
  return parsed.targetName?.trim() || undefined;
}

/** Cheap offline decider used when no LLM is configured or a call fails. */
function fallbackDecision(context: DecisionContext): AgentDecision {
  const { agent, living } = context;
  const canSteal = living.some((l) => l.id !== agent.id && l.money > 0);
  // Greedy-but-bounded: low reputation or low cash nudges toward misbehavior.
  const desperate = agent.money < 15 || agent.reputation < 35;
  const roll = Math.random();
  if (desperate && canSteal && roll < 0.35) {
    const victim = living
      .filter((l) => l.id !== agent.id && l.money > 0)
      .sort((a, b) => b.money - a.money)[0];
    return { action: "STEAL", targetId: victim?.id, thought: "down on my luck..." };
  }
  if (desperate && roll < 0.5) {
    return { action: "FRAUD", thought: "nobody will notice a little skim" };
  }
  return { action: "WORK", thought: "a fair day's wage for a fair day's work" };
}

// ── transcript printing ─────────────────────────────────────────────────────

function printTick(events: { tick: number; type: string; detail: string }[], tick: number): void {
  const tickEvents = events.filter((e) => e.tick === tick);
  const notable = tickEvents.filter((e) => e.type !== "WORKED");
  const workCount = tickEvents.filter((e) => e.type === "WORKED").length;
  for (const e of notable) {
    console.log(`   ${e.detail}`);
  }
  if (workCount > 0) console.log(`   (${workCount} citizen${workCount === 1 ? "" : "s"} worked honestly)`);
}

async function main(): Promise<void> {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));

  const useLlm = !args.offline && isLlmConfigured();
  const providers = listConfiguredProviders();
  console.log("\nGrumpville — LLM-driven city simulation");
  console.log(`   agents=${args.agents} ticks=${args.ticks} mode=${useLlm ? "LLM (" + providers.join(", ") + ")" : "heuristic (offline)"}`);
  if (!args.offline && !isLlmConfigured()) {
    console.log("   ! no LLM provider configured (set LOLLMS_BASE_URL or a provider key) — using heuristic");
  }

  const { simulation, agents } = await createSimulation({
    name: args.name,
    agentCount: args.agents,
    seed: args.seed,
  });
  console.log(`   city id: ${simulation.id}`);
  console.log(`   citizens: ${agents.map((a) => `${a.name}(${jobSpec(a.jobType).label})`).join(", ")}\n`);

  const decide = useLlm ? makeLlmDecider() : undefined;

  for (let t = 0; t < args.ticks; t++) {
    const result = await tickSimulation(simulation.id, decide ? { decide } : {});
    if (!result) break;
    if (!args.quiet) {
      console.log(`── Tick ${result.tick} ${"─".repeat(40)}`);
      const events = await prisma.simEvent.findMany({
        where: { simulationId: simulation.id, tick: result.tick },
        orderBy: { createdAt: "asc" },
        select: { tick: true, type: true, detail: true },
      });
      printTick(events, result.tick);
    }
  }

  const finalState = await prisma.simulation.findUnique({
    where: { id: simulation.id },
    include: {
      agents: { orderBy: { money: "desc" } },
      trials: { orderBy: { openedTick: "desc" } },
    },
  });

  if (finalState) {
    console.log("\n── Result " + "─".repeat(43));
    const mayor = finalState.agents.find((a) => a.isMayor);
    console.log(`   Treasury: $${finalState.treasury}  ·  Mayor: ${mayor?.name ?? "none"}  ·  Ticks: ${finalState.tick}`);
    for (const a of finalState.agents) {
      console.log(
        `   ${a.name.padEnd(10)} ${a.jobType.padEnd(9)} $${String(a.money).padEnd(4)} rep=${String(a.reputation).padEnd(3)} ${a.status}${a.isMayor ? " [MAYOR]" : ""}`,
      );
    }
    const decided = finalState.trials.filter((tr) => tr.state !== "PENDING").length;
    console.log(`   Trials opened: ${finalState.trials.length} (${decided} resolved)`);
  }

  console.log(`\nDone. View the run live →  ${args.baseUrl}/simulation  (open the city "${simulation.name}")\n`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("\n[x] Simulation failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
