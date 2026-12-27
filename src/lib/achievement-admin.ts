import { connectDB, isDbConfigured } from "@/lib/db";
import { AchievementOverrideModel } from "@/lib/models/AchievementOverride";
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_MAP,
  RARITY_ORDER,
  applyAchievementOverrides,
  toAchievementView,
  type AchievementDef,
  type AchievementOverride,
  type AchievementRarity,
  type AdminAchievement,
  type AdminAchievementsResponse,
  type Text,
} from "@/lib/achievements";

/**
 * Server side of the achievement manager. Definitions stay in code; this layer
 * only reads the `achievement_overrides` rows, merges them over the catalogue,
 * and writes the few fields an admin may change. Because a row can also be a
 * soft delete, a hidden plate keeps its id — and every claim stored against it.
 */

interface StoredOverride {
  id: string;
  name?: Partial<Text> | null;
  how?: Partial<Text> | null;
  target?: number | null;
  rarity?: string | null;
  deleted?: boolean | null;
  updatedAt?: Date | string | null;
}

function cleanText(value: Partial<Text> | null | undefined): Partial<Text> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const clean: Partial<Text> = {};
  for (const key of ["vi", "en", "zh"] as const) {
    const text = value[key];
    if (typeof text === "string" && text.trim()) clean[key] = text.trim().slice(0, 240);
  }
  return Object.keys(clean).length ? clean : undefined;
}

function toOverride(row: StoredOverride): AchievementOverride {
  return {
    id: row.id,
    name: cleanText(row.name),
    how: cleanText(row.how),
    target: typeof row.target === "number" ? row.target : undefined,
    rarity: typeof row.rarity === "string" ? (row.rarity as AchievementRarity) : undefined,
    deleted: Boolean(row.deleted),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : undefined,
  };
}

const OVERRIDES_TTL_MS = 60_000;
let overridesCache: { value: AchievementOverride[]; at: number } | null = null;
let overridesInflight: Promise<AchievementOverride[]> | null = null;

export function invalidateAchievementOverridesCache() {
  overridesCache = null;
}

/** Every stored override, newest edit last. Empty when the database is off. */
export async function getAchievementOverrides(): Promise<AchievementOverride[]> {
  if (!isDbConfigured()) return [];
  if (overridesCache && Date.now() - overridesCache.at < OVERRIDES_TTL_MS) {
    return overridesCache.value;
  }
  if (overridesInflight) return overridesInflight;

  overridesInflight = (async () => {
    try {
      await connectDB();
      const rows = (await AchievementOverrideModel.find({}).lean()) as unknown as StoredOverride[];
      const parsed = rows.filter((row) => typeof row?.id === "string").map(toOverride);
      overridesCache = { value: parsed, at: Date.now() };
      return parsed;
    } catch (error) {
      // The catalogue must still render when the override read fails: the learner
      // screen simply falls back to the authored definitions.
      console.error("[lexio] achievement overrides read failed:", error);
      return overridesCache?.value ?? [];
    } finally {
      overridesInflight = null;
    }
  })();

  return overridesInflight;
}

/** The catalogue learners see: code definitions with the admin edits merged in. */
export async function getEffectiveCatalogue(): Promise<AchievementDef[]> {
  const overrides = await getAchievementOverrides();
  return applyAchievementOverrides(ACHIEVEMENTS, overrides);
}

/**
 * The manager list. Unlike the learner catalogue this keeps deleted plates (so
 * they can be restored) and flags which rows were ever edited. Rows follow the
 * catalogue order; hidden ones are pushed to the end of their group.
 */
export function buildAdminAchievements(overrides: AchievementOverride[]): AdminAchievement[] {
  const byId = new Map(overrides.map((override) => [override.id, override]));
  const effective = applyAchievementOverrides(ACHIEVEMENTS, overrides);
  const effectiveById = new Map(effective.map((def) => [def.id, def]));

  const rows = ACHIEVEMENTS.map((base) => {
    const override = byId.get(base.id);
    const def = effectiveById.get(base.id) ?? base;
    return {
      ...toAchievementView(def, effective),
      deleted: Boolean(override?.deleted),
      edited: Boolean(override && !override.deleted),
      updatedAt: override?.updatedAt,
    } satisfies AdminAchievement;
  });

  return rows.sort((a, b) => Number(a.deleted) - Number(b.deleted));
}

export async function getAdminAchievements(): Promise<AdminAchievementsResponse> {
  const overrides = await getAchievementOverrides();
  const achievements = buildAdminAchievements(overrides);
  return {
    achievements,
    total: achievements.filter((row) => !row.deleted).length,
    deleted: achievements.filter((row) => row.deleted).length,
  };
}

export interface AdminAchievementPatch {
  name?: Partial<Text> | null;
  how?: Partial<Text> | null;
  target?: number | null;
  rarity?: string | null;
  deleted?: boolean;
}

const EDITABLE_RARITIES: AchievementRarity[] = RARITY_ORDER.filter(
  (rarity) => rarity !== "mythic"
);

function readTarget(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const target = Number(value);
  if (!Number.isFinite(target)) return undefined;
  return Math.min(100000, Math.max(1, Math.round(target)));
}

/**
 * Writes one override. The id must exist in the code catalogue, and only goal
 * plates accept a target/rarity change — a mythic plate is defined by what it
 * counts, not by a number someone typed.
 */
export async function updateAdminAchievement(
  id: string,
  patch: AdminAchievementPatch
): Promise<AdminAchievement | null> {
  const base = ACHIEVEMENT_MAP.get(id);
  if (!base) return null;

  await connectDB();
  const current = (await AchievementOverrideModel.findOne({ id }).lean()) as StoredOverride | null;
  const previous = current ? toOverride(current) : null;
  const goal = "target" in base;

  const name = cleanText(patch.name) ?? previous?.name;
  const how = cleanText(patch.how) ?? previous?.how;
  const target = goal && patch.target !== undefined ? readTarget(patch.target) : previous?.target;
  const rarity =
    goal && typeof patch.rarity === "string" && EDITABLE_RARITIES.includes(patch.rarity as AchievementRarity)
      ? (patch.rarity as AchievementRarity)
      : previous?.rarity;
  const deleted = typeof patch.deleted === "boolean" ? patch.deleted : previous?.deleted ?? false;

  const next = {
    id,
    name,
    how,
    target: goal ? target : undefined,
    rarity: goal ? rarity : undefined,
    deleted,
    updatedAt: new Date(),
  };

  await AchievementOverrideModel.updateOne({ id }, { $set: next }, { upsert: true });
  invalidateAchievementOverridesCache();

  const overrides = await getAchievementOverrides();
  return buildAdminAchievements(overrides).find((row) => row.id === id) ?? null;
}

/** Soft delete / restore; the claim rows stay untouched. */
export async function setAdminAchievementDeleted(id: string, deleted: boolean) {
  return updateAdminAchievement(id, { deleted });
}
