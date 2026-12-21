
/**
 * Programmable simulation configuration.
 *
 * Simulations are driven by a small YAML (or JSON) document that parametrizes
 * everything: the scenario kind, names, seeds, the money supply, rule numbers,
 * and optional Ethereum token binding. This module parses a dependency-free
 * YAML subset and normalizes it into a typed {@link SimConfig}.
 */

export type ScenarioKind = "CITY" | "WAR";

/** Optional on-chain binding for a simulation's currency. */
export type TokenBinding = {
  /** Chain id or name, e.g. "mainnet" | "sepolia" | 1. */
  chain?: string;
  /** ERC-20 / token contract address (0x...). */
  address?: string;
  /** Token standard, defaults to ERC-20. */
  standard?: string;
  /** Display symbol, e.g. GRUMP. */
  symbol?: string;
  /** Block explorer base URL for links. */
  explorer?: string;
};

export type EconomyConfig = {
  currency: string;
  symbol: string;
  /** Starting money handed to each founder. */
  initialMoney: number;
  /** Starting town treasury. */
  treasury: number;
  /** Optional total-money supply cap (excess is taxed back, 0 = uncapped). */
  maxMoneySupply: number;
  /** Cost of a meal / day for an agent (starting food price). */
  foodCost: number;
  /** Current market price of food (optional; defaults to foodCost). */
  foodPrice?: number;
  /** Authority price ceiling â€” above this, the town caps & fines (optional). */
  priceCap?: number;
  /** Multiplier applied to job wages. */
  wageMultiplier: number;
  token?: TokenBinding;
};

export type FoundingCast = {
  name?: string;
  persona?: string;
  temperature?: number;
  jobType?: string;
};

export type RulesConfig = {
  discoveryChance: number;
  jailTicks: number;
  strikeExileLimit: number;
  mayorTermTicks: number;
  theftRate: number;
  fraudRate: number;
  /** Line-of-sight radius (world units) used to localize perception. */
  sightRadius: number;
};

export type WarConfig = {
  nations: number;
  provincesPerNation: number;
  startingArmy: number;
  startingTreasury: number;
  recruitCost: number;
  attackPower: number;
  fortifyCost: number;
  truceTicks: number;
  victoryProvinces: number;
};

export type SimConfig = {
  kind: ScenarioKind;
  name: string;
  /** Optional icon: a preset name, inline <svg>, or data URL. */
  icon?: string;
  seed?: number;
  agentCount: number;
  agents: FoundingCast[];
  /** Scripted NPC templates; each entry is duplicated `count` times. */
  npcs?: { name?: string; jobType?: string; count?: number; template?: string; thrift?: number; aggression?: number; sociability?: number; spendRate?: number; money?: number; temperature?: number }[];
  economy: EconomyConfig;
  rules: RulesConfig;
  war?: WarConfig;
  /** Raw config retained for debugging/round-tripping. */
  raw?: unknown;
};

export type SimConfigInput = Partial<SimConfig> & {
  kind?: string;
  // Flat aliases accepted from YAML/JSON for convenience.
  treasury?: number;
  initialMoney?: number;
  maxMoneySupply?: number;
};

/** Defaults keep the original Grumpville city behavior intact. */
export const DEFAULT_CITY_CONFIG: SimConfig = {
  kind: "CITY",
  name: "New Grumpville",
  agentCount: 6,
  agents: [],
  economy: {
    currency: "GrumpCoin",
    symbol: "$",
    initialMoney: 20,
    treasury: 100,
    maxMoneySupply: 0,
    foodCost: 3,
    wageMultiplier: 1,
  },
  rules: {
    discoveryChance: 0.45,
    jailTicks: 2,
    strikeExileLimit: 3,
    mayorTermTicks: 5,
    theftRate: 0.08,
    fraudRate: 0.04,
    sightRadius: 260,
  },
};

export const DEFAULT_WAR_CONFIG: SimConfig = {
  kind: "WAR",
  name: "Grump World War",
  agentCount: 4,
  agents: [],
  economy: {
    currency: "WarCoin",
    symbol: "$",
    initialMoney: 120,
    treasury: 60,
    maxMoneySupply: 0,
    foodCost: 4,
    wageMultiplier: 1,
  },
  rules: {
    discoveryChance: 0.4,
    jailTicks: 1,
    strikeExileLimit: 5,
    mayorTermTicks: 5,
    theftRate: 0,
    fraudRate: 0,
    sightRadius: 260,
  },
  war: {
    nations: 4,
    provincesPerNation: 3,
    startingArmy: 10,
    startingTreasury: 120,
    recruitCost: 12,
    attackPower: 8,
    fortifyCost: 10,
    truceTicks: 3,
    victoryProvinces: 8,
  },
};

// ─────────────────────────── YAML subset parser ────────────────────────────

type YamlLine = { indent: number; text: string };

function stripComment(line: string): string {
  // Remove a trailing # comment not inside quotes.
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charAt(i);
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble) {
      // Only treat as comment if at start or preceded by whitespace.
      if (i === 0 || /\s/.test(line.charAt(i - 1))) return line.slice(0, i);
    }
  }
  return line;
}

function tokenizeYaml(source: string): YamlLine[] {
  const out: YamlLine[] = [];
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const noComment = stripComment(raw);
    if (noComment.trim() === "") continue;
    const indent = noComment.length - noComment.trimStart().length;
    out.push({ indent, text: noComment.trim() });
  }
  return out;
}

function parseScalar(value: string): unknown {
  const v = value.trim();
  if (v === "") return "";
  if (v === "null" || v === "~") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  // Inline list [a, b, c]
  if (v.startsWith("[") && v.endsWith("]")) {
    const inner = v.slice(1, -1).trim();
    if (inner === "") return [];
    return inner.split(",").map((p) => parseScalar(p));
  }
  // Quoted strings
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  // Numbers
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function parseBlock(lines: YamlLine[], start: number, indent: number): { value: unknown; next: number } {
  // A list item at this indent starts with "- ".
  if (start < lines.length && lines[start]?.indent === indent && lines[start]?.text.startsWith("-")) {
    return parseList(lines, start, indent);
  }
  return parseMap(lines, start, indent);
}

function parseList(lines: YamlLine[], start: number, indent: number): { value: unknown[]; next: number } {
  const arr: unknown[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line || line.indent !== indent || !line.text.startsWith("-")) break;
    const rest = line.text.slice(1).trim();
    if (rest === "") {
      // Nested block under the dash.
      const child = parseBlock(lines, i + 1, indent + 2);
      arr.push(child.value);
      i = child.next;
    } else if (rest.includes(":") && !rest.startsWith('"') && !rest.startsWith("'") && !rest.startsWith("[")) {
      // Inline first key of an object item: "- key: value" possibly with more keys indented.
      const obj: Record<string, unknown> = {};
      const colon = rest.indexOf(":");
      const key = rest.slice(0, colon).trim();
      const val = rest.slice(colon + 1).trim();
      obj[key] = val === "" ? null : parseScalar(val);
      // Consume subsequent indented lines as sibling keys.
      let j = i + 1;
      const childIndent = indent + 2;
      while (j < lines.length) {
        const next = lines[j];
        if (!next || next.indent <= indent) break;
        if (next.indent === childIndent || next.indent === indent + 2) {
          const sub = parseMap(lines, j, next.indent);
          Object.assign(obj, sub.value as Record<string, unknown>);
          j = sub.next;
        } else {
          j += 1;
        }
      }
      arr.push(obj);
      i = j;
    } else {
      arr.push(parseScalar(rest));
      i += 1;
    }
  }
  return { value: arr, next: i };
}

function parseMap(lines: YamlLine[], start: number, indent: number): { value: Record<string, unknown>; next: number } {
  const obj: Record<string, unknown> = {};
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line || line.indent !== indent) break;
    if (line.text.startsWith("-")) break;
    const colon = line.text.indexOf(":");
    if (colon < 0) {
      i += 1;
      continue;
    }
    const key = line.text.slice(0, colon).trim();
    const rest = line.text.slice(colon + 1).trim();
    if (rest === "") {
      // Look ahead for a nested block (deeper indent).
      const nextLine = lines[i + 1];
      if (nextLine && nextLine.indent > indent) {
        const child = parseBlock(lines, i + 1, nextLine.indent);
        obj[key] = child.value;
        i = child.next;
      } else {
        obj[key] = null;
        i += 1;
      }
    } else {
      obj[key] = parseScalar(rest);
      i += 1;
    }
  }
  return { value: obj, next: i };
}

/** Parse a YAML subset (nested maps, lists, inline lists, scalars, comments). */
export function parseYaml(source: string): Record<string, unknown> {
  const lines = tokenizeYaml(source);
  if (lines.length === 0) return {};
  const rootIndent = lines[0]?.indent ?? 0;
  const result = parseBlock(lines, 0, rootIndent);
  return (result.value as Record<string, unknown>) ?? {};
}

// ──────────────────────────── config normalization ──────────────────────────

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function num(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function mergeEconomy(base: EconomyConfig, raw: Record<string, unknown>): EconomyConfig {
  const tokenRaw = asRecord(raw.token);
  const token: TokenBinding | undefined =
    Object.keys(tokenRaw).length > 0
      ? {
          chain: str(tokenRaw.chain, undefined as unknown as string) || undefined,
          address: str(tokenRaw.address, "") || undefined,
          standard: str(tokenRaw.standard, "") || undefined,
          symbol: str(tokenRaw.symbol, "") || undefined,
          explorer: str(tokenRaw.explorer, "") || undefined,
        }
      : undefined;
  return {
    currency: str(raw.currency, base.currency),
    symbol: str(raw.symbol, base.symbol),
    initialMoney: num(raw.initialMoney, base.initialMoney),
    treasury: num(raw.treasury, base.treasury),
    maxMoneySupply: num(raw.maxMoneySupply, base.maxMoneySupply),
    foodCost: num(raw.foodCost, base.foodCost),
    foodPrice: typeof raw.foodPrice === "number" ? raw.foodPrice : base.foodPrice,
    priceCap: typeof raw.priceCap === "number" ? raw.priceCap : base.priceCap,
    wageMultiplier: num(raw.wageMultiplier, base.wageMultiplier),
    token,
  };
}

function mergeRules(base: RulesConfig, raw: Record<string, unknown>): RulesConfig {
  return {
    discoveryChance: num(raw.discoveryChance, base.discoveryChance),
    jailTicks: num(raw.jailTicks, base.jailTicks),
    strikeExileLimit: num(raw.strikeExileLimit, base.strikeExileLimit),
    mayorTermTicks: num(raw.mayorTermTicks, base.mayorTermTicks),
    theftRate: num(raw.theftRate, base.theftRate),
    fraudRate: num(raw.fraudRate, base.fraudRate),
    sightRadius: num(raw.sightRadius, base.sightRadius),
  };
}

function mergeWar(base: WarConfig, raw: Record<string, unknown>): WarConfig {
  return {
    nations: num(raw.nations, base.nations),
    provincesPerNation: num(raw.provincesPerNation, base.provincesPerNation),
    startingArmy: num(raw.startingArmy, base.startingArmy),
    startingTreasury: num(raw.startingTreasury, base.startingTreasury),
    recruitCost: num(raw.recruitCost, base.recruitCost),
    attackPower: num(raw.attackPower, base.attackPower),
    fortifyCost: num(raw.fortifyCost, base.fortifyCost),
    truceTicks: num(raw.truceTicks, base.truceTicks),
    victoryProvinces: num(raw.victoryProvinces, base.victoryProvinces),
  };
}

function normalizeCast(raw: unknown): FoundingCast[] {
  if (!Array.isArray(raw)) return [];
  const out: FoundingCast[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (Object.keys(rec).length === 0) continue;
    out.push({
      name: typeof rec.name === "string" ? rec.name : undefined,
      persona: typeof rec.persona === "string" ? rec.persona : undefined,
      temperature: typeof rec.temperature === "number" ? rec.temperature : undefined,
      jobType: typeof rec.jobType === "string" ? rec.jobType : undefined,
    });
  }
  return out;
}

/**
 * Normalize a raw config (object OR YAML string OR null) into a full SimConfig.
 * Unknown kinds fall back to CITY. Missing fields inherit scenario defaults.
 */
export function normalizeSimConfig(input: unknown): SimConfig {
  let source: Record<string, unknown>;
  if (typeof input === "string") {
    source = parseYaml(input);
  } else {
    source = asRecord(input);
  }
  const kindRaw = str(source.kind, "CITY").toUpperCase();
  const kind: ScenarioKind = kindRaw === "WAR" ? "WAR" : "CITY";
  const base = kind === "WAR" ? DEFAULT_WAR_CONFIG : DEFAULT_CITY_CONFIG;

  const economyRaw = asRecord(source.economy);
  // Allow flat treasury/initialMoney/maxMoneySupply aliases to override.
  if (typeof source.treasury === "number") economyRaw.treasury = source.treasury;
  if (typeof source.initialMoney === "number") economyRaw.initialMoney = source.initialMoney;
  if (typeof source.maxMoneySupply === "number") economyRaw.maxMoneySupply = source.maxMoneySupply;

  const economy = mergeEconomy(base.economy, economyRaw);
  const rules = mergeRules(base.rules, asRecord(source.rules));
  const war = kind === "WAR" ? mergeWar(base.war as WarConfig, asRecord(source.war)) : undefined;

  const agents = normalizeCast(source.agents);
  const npcsRaw = Array.isArray(source.npcs) ? source.npcs : [];
  const npcs = npcsRaw
    .map((n) => {
      const r = n && typeof n === "object" ? (n as Record<string, unknown>) : null;
      if (!r) return null;
      return {
        name: typeof r.name === "string" ? r.name : undefined,
        jobType: typeof r.jobType === "string" ? r.jobType : typeof r.job === "string" ? (r.job as string) : undefined,
        count: typeof r.count === "number" ? r.count : undefined,
        template: typeof r.template === "string" ? r.template : undefined,
        thrift: typeof r.thrift === "number" ? r.thrift : undefined,
        aggression: typeof r.aggression === "number" ? r.aggression : undefined,
        sociability: typeof r.sociability === "number" ? r.sociability : undefined,
        spendRate: typeof r.spendRate === "number" ? r.spendRate : undefined,
        money: typeof r.money === "number" ? r.money : undefined,
        temperature: typeof r.temperature === "number" ? r.temperature : undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const agentCountRaw = num(source.agentCount, kind === "WAR" ? (war?.nations ?? 4) : (agents.length || 6));
  const agentCount = Math.max(2, Math.min(64, Math.floor(agentCountRaw)));

  const iconRaw = typeof source.icon === "string" ? source.icon.trim() : undefined;
  return {
    kind,
    name: str(source.name, base.name),
    icon: iconRaw || undefined,
    seed: typeof source.seed === "number" ? source.seed : undefined,
    agentCount,
    agents,
    npcs: npcs.length > 0 ? npcs : undefined,
    economy,
    rules,
    war,
    raw: input ?? undefined,
  };
}
