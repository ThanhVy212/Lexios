import { dayNumber, longestStreak } from "@/lib/streak";
import type { StudyLog, WordProgress } from "@/lib/types";

/**
 * The achievement collection. Artwork lives in
 * `public/assets/achievement-collection`, one folder per group and two plates
 * per achievement (`-locked` / `-unlocked`) — the unlock plate is only ever
 * shown after the learner has claimed it.
 *
 * Nothing is unlocked by the app itself: `evaluateAchievements` reports how far
 * every goal has come, and only `claim` writes the unlock record.
 */

export const GAME_MODES = [
  "spelling",
  "memory",
  "choice",
  "context",
  "scramble",
  "sentence",
  "listening",
  "fill",
  "speed",
] as const;

export type GameMode = (typeof GAME_MODES)[number];

export type AchievementGroup = "streak" | "game" | "habit" | "review" | "word" | "special";

export type AchievementRarity = "common" | "rare" | "epic" | "legendary" | "mythic";

/** What the progress bar counts after the slash. */
export type AchievementUnit =
  | "words"
  | "rounds"
  | "days"
  | "weeks"
  | "reviews"
  | "games"
  | "answers"
  | "steps"
  | "achievements";

export interface GameModeStat {
  plays: number;
  correct: number;
  wrong: number;
  bestScore: number;
  /** Completed rounds with no wrong answer. */
  cleanRuns: number;
}

/** Everything the game side of the collection needs, aggregated per mode. */
export interface GameProgress {
  modes: Partial<Record<GameMode, GameModeStat>>;
  /** Longest run of completed rounds without a single mistake. */
  bestCleanRunStreak: number;
  /** Longest run of correct answers inside a review session. */
  bestReviewAnswerStreak: number;
}

export const EMPTY_GAME_PROGRESS: GameProgress = {
  modes: {},
  bestCleanRunStreak: 0,
  bestReviewAnswerStreak: 0,
};

export interface AchievementInput {
  logs: Record<string, StudyLog>;
  wordProgress: Record<string, WordProgress>;
  games: GameProgress;
  /** New words a day has to reach before the day counts as a finished goal. */
  dailyGoal: number;
}

export type Text = { vi: string; en: string; zh: string };

/** Numbers every goal is measured against, computed once per evaluation. */
export interface AchievementMetrics {
  learnedWords: number;
  wordsAtStep3: number;
  wordsAtStep5: number;
  reviews: number;
  onTimeReviews: number;
  bestStreak: number;
  /** Longest stretch of days with no study at all, inside the active history. */
  longestGap: number;
  gamePlays: number;
  playedModes: number;
  bestDayPlays: number;
  dailyGameRun: number;
  perfectModes: number;
  strongModes: number;
  bestSpeedScore: number;
  modeCorrect: Record<GameMode, number>;
  bestPerfectRun: number;
  bestReviewRun: number;
  earlyDays: number;
  lateDays: number;
  weekendRun: number;
  goalRun: number;
  knowledgeRun: number;
}

type Measure = (metrics: AchievementMetrics) => number;

/** Mythic plates are earned by finishing other plates, not by raw counters. */
type MythicRef = { kind: "all" } | { kind: "group"; group: AchievementGroup } | { kind: "ids"; ids: string[] };

interface AchievementBase {
  id: string;
  group: AchievementGroup;
  rarity: AchievementRarity;
  /** File name inside the group folder, without the `-locked`/`-unlocked` tail. */
  slug: string;
  unit: AchievementUnit;
  name: Text;
  how: Text;
}

export interface GoalAchievement extends AchievementBase {
  rarity: Exclude<AchievementRarity, "mythic">;
  target: number;
  measure: Measure;
}

export interface MythicAchievement extends AchievementBase {
  rarity: "mythic";
  mythic: MythicRef;
}

export type AchievementDef = GoalAchievement | MythicAchievement;

/**
 * A plate as a screen reads it. Functions never leave the server, so the
 * catalogue that reaches the client is this flat, serialisable shape — and it is
 * the same shape the admin manager edits.
 */
export interface AchievementView extends AchievementBase {
  /** The denominator of the progress bar; for mythic plates, how many plates it waits on. */
  target: number;
  mythic: boolean;
}

/** Fields an admin can change without touching the metric behind a plate. */
export interface AchievementOverride {
  id: string;
  name?: Partial<Text>;
  how?: Partial<Text>;
  /** Only goal plates have a target; mythic plates count other plates. */
  target?: number;
  rarity?: AchievementRarity;
  /** Soft delete: the plate leaves the collection but can be restored. */
  deleted?: boolean;
  updatedAt?: string;
}

/** A row of the admin manager: the merged plate plus how it got there. */
export interface AdminAchievement extends AchievementView {
  /** Hidden from learners; the admin list still shows it so it can return. */
  deleted: boolean;
  /** The code catalogue was patched at least once (text, target or rarity). */
  edited: boolean;
  updatedAt?: string;
}

export interface AdminAchievementsResponse {
  achievements: AdminAchievement[];
  /** Catalogue size without the deleted rows — what learners actually see. */
  total: number;
  deleted: number;
}

export interface AchievementState {
  id: string;
  progress: number;
  target: number;
  /** Goal reached — the learner may now claim it. */
  completed: boolean;
  /** ISO timestamp of the claim, or empty while it is still unclaimed. */
  unlockedAt: string;
}

const FOLDERS: Record<AchievementGroup, string> = {
  streak: "streak-achievement",
  game: "game-achievement",
  habit: "habit-achievement",
  review: "review-achievement",
  word: "word-achievement",
  special: "special-achievement",
};

export const RARITY_STYLES: Record<
  AchievementRarity,
  { light: string; deep: string; glow: string; label: string }
> = {
  common: { light: "#9fe3e0", deep: "#3f7f86", glow: "#9fe3e073", label: "#3f7f86" },
  rare: { light: "#5cc8ff", deep: "#1b6fa8", glow: "#5cc8ff73", label: "#1b6fa8" },
  epic: { light: "#b58cff", deep: "#5b34b8", glow: "#b58cff73", label: "#5b34b8" },
  legendary: { light: "#ffd36b", deep: "#b8741a", glow: "#ffd36b73", label: "#b8741a" },
  mythic: { light: "#ffa6e0", deep: "#e0a43a", glow: "#ffa6e073", label: "#c2410c" },
};

export const GROUP_ORDER: AchievementGroup[] = ["word", "review", "game", "streak", "habit", "special"];

/** Group heading key — the copy lives in the i18n EXTRA table. */
export const GROUP_LABEL: Record<AchievementGroup, string> = {
  word: "achievements.groupWord",
  review: "achievements.groupReview",
  game: "achievements.groupGame",
  streak: "achievements.groupStreak",
  habit: "achievements.groupHabit",
  special: "achievements.groupSpecial",
};

export function badgeArt(group: AchievementGroup, slug: string, unlocked: boolean) {
  return `/assets/achievement-collection/${FOLDERS[group]}/${slug}-${unlocked ? "unlocked" : "locked"}.svg`;
}

/** Rarity ladder, easiest first — the order plates are listed in. */
export const RARITY_ORDER: AchievementRarity[] = ["common", "rare", "epic", "legendary", "mythic"];

/** How many claimed plates a profile may put on show. */
export const SHOWCASE_LIMIT = 5;

/**
 * How many plates a mythic plate is waiting on: its whole group, a pair of other
 * mythics, or the entire catalogue. That count is its real difficulty, because a
 * mythic goal has no target of its own — one group is 4 plates, another 21.
 */
function mythicCost(def: MythicAchievement, list: AchievementDef[], seen = new Set<string>()): number {
  const ref = def.mythic;
  if (ref.kind === "group") {
    return list.filter((entry) => entry.group === ref.group && entry.rarity !== "mythic").length;
  }
  if (ref.kind === "ids") {
    return ref.ids.reduce((total, id) => {
      const target = list.find((entry) => entry.id === id);
      // A missing or already counted reference still costs one step.
      if (!target || seen.has(id)) return total + 1;
      seen.add(id);
      return total + ("target" in target ? 1 : mythicCost(target, list, seen));
    }, 0);
  }
  return list.filter((entry) => entry.id !== def.id).length;
}

/**
 * Easy → hard inside each group: rarity first, then the size of the goal it asks
 * for. `sort` is stable, so equal entries keep their authored order.
 */
export function sortAchievements(list: AchievementDef[]): AchievementDef[] {
  const group = (def: AchievementDef) => GROUP_ORDER.indexOf(def.group);
  const rank = (def: AchievementDef) => RARITY_ORDER.indexOf(def.rarity);
  const goal = (def: AchievementDef) => ("target" in def ? def.target : mythicCost(def, list));
  return [...list].sort((a, b) => group(a) - group(b) || rank(a) - rank(b) || goal(a) - goal(b));
}

/* ------------------------------------------------------------------ metrics */

const WEEKDAYS_IN_WEEK = 7;

/** Consecutive runs inside an already sorted list of day numbers. */
function longestRun(days: number[]) {
  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1;
    previous = day;
    best = Math.max(best, run);
  }
  return best;
}

/**
 * Weeks that carry both a Saturday and a Sunday, counted as consecutive
 * calendar weeks (Sunday starts the week, exactly like the activity calendar).
 *
 * The pair is credited to the week of its Sunday: with a Sunday-start calendar
 * a Saturday sits in the previous week index, so using the Saturday's own index
 * would book one weekend under two weeks and inflate the run.
 */
function weekendRun(activeDays: Set<number>) {
  const weekends = new Set<number>();
  for (const day of activeDays) {
    const weekday = (((day + 4) % 7) + 7) % 7; // 0 = Sunday
    if (weekday !== 0 && weekday !== 6) continue;
    // Saturday → its Sunday; Sunday → itself.
    const sunday = weekday === 6 ? day + 1 : day;
    if (!activeDays.has(sunday) || !activeDays.has(sunday - 1)) continue;
    weekends.add(Math.floor((sunday + 4) / WEEKDAYS_IN_WEEK));
  }
  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const week of [...weekends].sort((a, b) => a - b)) {
    run = week === previous + 1 ? run + 1 : 1;
    previous = week;
    best = Math.max(best, run);
  }
  return best;
}

export function achievementMetrics(input: AchievementInput): AchievementMetrics {
  const records = Object.values(input.wordProgress);
  const active: number[] = [];
  const early: number[] = [];
  const late: number[] = [];
  const gameDays: number[] = [];
  const goalDays: number[] = [];
  const knowledgeDays: number[] = [];

  let reviews = 0;
  let onTimeReviews = 0;
  let bestDayPlays = 0;

  for (const log of Object.values(input.logs)) {
    const day = dayNumber(log.date);
    if (!Number.isFinite(day)) continue;

    reviews += log.reviewAnswers ?? 0;
    onTimeReviews += log.onTime ?? 0;
    if (log.newWords + log.reviews > 0) active.push(day);
    if ((log.early ?? 0) > 0) early.push(day);
    if ((log.late ?? 0) > 0) late.push(day);

    const plays = log.games ?? 0;
    if (plays > 0) {
      gameDays.push(day);
      bestDayPlays = Math.max(bestDayPlays, plays);
      if (log.newWords > 0 && log.reviews > 0) knowledgeDays.push(day);
    }
    if (log.newWords >= Math.max(1, input.dailyGoal) && log.reviews > 0 && plays >= 3) {
      goalDays.push(day);
    }
  }

  active.sort((a, b) => a - b);
  let longestGap = 0;
  for (let index = 1; index < active.length; index += 1) {
    longestGap = Math.max(longestGap, active[index] - active[index - 1] - 1);
  }

  const modes = input.games.modes;
  const modeCorrect = Object.fromEntries(GAME_MODES.map((mode) => [mode, modes[mode]?.correct ?? 0])) as Record<
    GameMode,
    number
  >;

  let gamePlays = 0;
  let playedModes = 0;
  let perfectModes = 0;
  let strongModes = 0;
  for (const mode of GAME_MODES) {
    const stat = modes[mode];
    if (!stat || stat.plays <= 0) continue;
    gamePlays += stat.plays;
    playedModes += 1;
    if (stat.cleanRuns > 0) perfectModes += 1;
    const answered = stat.correct + stat.wrong;
    if (answered > 0 && stat.correct / answered >= 0.8) strongModes += 1;
  }

  return {
    learnedWords: records.length,
    wordsAtStep3: records.filter((record) => Math.max(1, record.step) >= 3).length,
    wordsAtStep5: records.filter((record) => record.mastered || record.step >= 5).length,
    reviews,
    onTimeReviews,
    bestStreak: longestStreak(input.logs),
    longestGap,
    gamePlays,
    playedModes,
    bestDayPlays,
    dailyGameRun: longestRun(
      Object.values(input.logs)
        .filter((log) => (log.games ?? 0) >= 5)
        .map((log) => dayNumber(log.date))
        .filter((day) => Number.isFinite(day))
        .sort((a, b) => a - b)
    ),
    perfectModes,
    strongModes,
    bestSpeedScore: modes.speed?.bestScore ?? 0,
    modeCorrect,
    bestPerfectRun: input.games.bestCleanRunStreak,
    bestReviewRun: input.games.bestReviewAnswerStreak,
    earlyDays: new Set(early).size,
    lateDays: new Set(late).size,
    weekendRun: weekendRun(new Set(active)),
    goalRun: longestRun(goalDays.sort((a, b) => a - b)),
    knowledgeRun: longestRun(knowledgeDays.sort((a, b) => a - b)),
  };
}

/* ---------------------------------------------------------------- catalogue */

const ALL_ROUNDS = GAME_MODES.length;

/** id | group | rarity | slug | target | unit | vi/en/zh name | vi/en/zh goal */
const CATALOGUE: AchievementDef[] = [
  /* ---------------------------------------------------------------- streak */
  {
    id: "frozen",
    group: "streak",
    rarity: "common",
    slug: "frozen",
    target: 1,
    unit: "steps",
    name: { vi: "Đóng băng", en: "Frozen", zh: "冰封" },
    how: {
      vi: "Quay lại app sau 3 ngày không ghé thăm",
      en: "Come back after three days away",
      zh: "离开 3 天后重新打开应用",
    },
    measure: (m) => (m.longestGap >= 3 ? 1 : 0),
  },
  {
    id: "spark-of-fire",
    group: "streak",
    rarity: "common",
    slug: "spark-of-fire",
    // Tier 1 of the badge ladder: the flame lights up at day 1 (1–2 days).
    target: 1,
    unit: "days",
    name: { vi: "Tia lửa đầu tiên", en: "Spark of Fire", zh: "第一点火花" },
    how: {
      vi: "Bắt đầu chuỗi 1 ngày — badge lửa cấp 1",
      en: "Start a 1-day streak — fire badge tier 1",
      zh: "开始连续 1 天 — 火焰徽章 1 级",
    },
    measure: (m) => m.bestStreak,
  },
  {
    id: "ignited",
    group: "streak",
    rarity: "rare",
    slug: "ignited",
    // Tier 2: 3–6 days.
    target: 3,
    unit: "days",
    name: { vi: "Bùng cháy", en: "Ignited", zh: "燃起" },
    how: {
      vi: "Giữ chuỗi 3 ngày liên tiếp — badge lửa cấp 2",
      en: "Keep a 3-day streak — fire badge tier 2",
      zh: "保持连续 3 天 — 火焰徽章 2 级",
    },
    measure: (m) => m.bestStreak,
  },
  {
    id: "blazing-flame",
    group: "streak",
    rarity: "epic",
    slug: "blazing-flame",
    // Tier 3: 7–13 days.
    target: 7,
    unit: "days",
    name: { vi: "Rực lửa", en: "Blazing Flame", zh: "熊熊烈火" },
    how: {
      vi: "Giữ chuỗi 7 ngày liên tiếp — badge lửa cấp 3",
      en: "Keep a 7-day streak — fire badge tier 3",
      zh: "保持连续 7 天 — 火焰徽章 3 级",
    },
    measure: (m) => m.bestStreak,
  },
  {
    id: "inferno",
    group: "streak",
    rarity: "epic",
    slug: "inferno",
    // Tier 4: 14–29 days.
    target: 14,
    unit: "days",
    name: { vi: "Bão lửa", en: "Inferno", zh: "地狱火海" },
    how: {
      vi: "Giữ chuỗi 14 ngày liên tiếp — badge lửa cấp 4",
      en: "Keep a 14-day streak — fire badge tier 4",
      zh: "保持连续 14 天 — 火焰徽章 4 级",
    },
    measure: (m) => m.bestStreak,
  },
  {
    id: "eternal-flame",
    group: "streak",
    rarity: "legendary",
    slug: "eternal-flame",
    // Tier 5: 30+ days.
    target: 30,
    unit: "days",
    name: { vi: "Ngọn lửa bất diệt", en: "Eternal Flame", zh: "永恒之火" },
    how: {
      vi: "Giữ chuỗi 30 ngày liên tiếp — badge lửa cấp 5",
      en: "Keep a 30-day streak — fire badge tier 5",
      zh: "保持连续 30 天 — 火焰徽章 5 级",
    },
    measure: (m) => m.bestStreak,
  },

  /* ------------------------------------------------------------------ game */
  {
    id: "daily-game-marathon",
    group: "game",
    rarity: "legendary",
    slug: "daily-game-marathon",
    target: 7,
    unit: "days",
    name: { vi: "Cày game mỗi ngày", en: "Daily Game Marathon", zh: "每日游戏马拉松" },
    how: {
      vi: "Hoàn thành 5 lượt chơi mỗi ngày, liên tục 7 ngày",
      en: "Finish five game rounds a day for seven days in a row",
      zh: "连续 7 天每天完成 5 局游戏",
    },
    measure: (m) => m.dailyGameRun,
  },
  {
    id: "game-addict",
    group: "game",
    rarity: "rare",
    slug: "game-addict",
    target: 100,
    unit: "rounds",
    name: { vi: "Nghiện game", en: "Game Addict", zh: "游戏成瘾" },
    how: {
      vi: "Hoàn thành 100 lượt chơi game bất kỳ",
      en: "Finish 100 game rounds of any kind",
      zh: "完成任意 100 局游戏",
    },
    measure: (m) => m.gamePlays,
  },
  {
    id: "game-completionist",
    group: "game",
    rarity: "common",
    slug: "game-completionist",
    target: ALL_ROUNDS,
    unit: "games",
    name: { vi: "Người chinh phục mọi trò chơi", en: "Game Completionist", zh: "游戏全通关" },
    how: {
      vi: "Chơi đủ cả 9 loại game",
      en: "Play all nine games",
      zh: "玩遍全部 9 个游戏",
    },
    measure: (m) => m.playedModes,
  },
  {
    id: "game-explorer",
    group: "game",
    rarity: "common",
    slug: "game-explorer",
    target: 3,
    unit: "games",
    name: { vi: "Nhà thám hiểm trò chơi", en: "Game Explorer", zh: "游戏探险家" },
    how: {
      vi: "Chơi 3 loại game khác nhau",
      en: "Play three different games",
      zh: "玩 3 个不同的游戏",
    },
    measure: (m) => m.playedModes,
  },
  {
    id: "gaming-marathon",
    group: "game",
    rarity: "epic",
    slug: "gaming-marathon",
    target: 25,
    unit: "rounds",
    name: { vi: "Cuộc đua cày game", en: "Gaming Marathon", zh: "游戏冲刺" },
    how: {
      vi: "Hoàn thành 25 lượt chơi trong một ngày",
      en: "Finish 25 game rounds in a single day",
      zh: "一天内完成 25 局游戏",
    },
    measure: (m) => m.bestDayPlays,
  },
  {
    id: "no-weakness",
    group: "game",
    rarity: "epic",
    slug: "no-weakness",
    target: ALL_ROUNDS,
    unit: "games",
    name: { vi: "Không có điểm yếu", en: "No Weakness", zh: "毫无弱点" },
    how: {
      vi: "Đạt ít nhất 80% chính xác ở mọi trò chơi",
      en: "Reach at least 80% accuracy in every game",
      zh: "每个游戏的准确率都达到 80%",
    },
    measure: (m) => m.strongModes,
  },
  {
    id: "perfect-completion",
    group: "game",
    rarity: "rare",
    slug: "perfect-completion",
    target: 1,
    unit: "rounds",
    name: { vi: "Hoàn thành hoàn hảo", en: "Perfect Completion", zh: "完美通关" },
    how: {
      vi: "Hoàn thành một lượt chơi không sai câu nào",
      en: "Finish one game round without a single mistake",
      zh: "完成一局游戏且没有失误",
    },
    measure: (m) => m.perfectModes,
  },
  {
    id: "perfect-streak",
    group: "game",
    rarity: "epic",
    slug: "perfect-streak",
    target: 5,
    unit: "rounds",
    name: { vi: "Chuỗi hoàn hảo", en: "Perfect Streak", zh: "完美连胜" },
    how: {
      vi: "Đạt 100% chính xác ở 5 lượt chơi liên tiếp",
      en: "Score 100% in five game rounds in a row",
      zh: "连续 5 局游戏拿到 100%",
    },
    measure: (m) => m.bestPerfectRun,
  },
  {
    id: "perfect-trio",
    group: "game",
    rarity: "rare",
    slug: "perfect-trio",
    target: 3,
    unit: "games",
    name: { vi: "Bộ ba hoàn hảo", en: "Perfect Trio", zh: "完美三连" },
    how: {
      vi: "Đạt 100% chính xác ở 3 trò chơi khác nhau",
      en: "Score 100% in three different games",
      zh: "在 3 个不同的游戏中拿到 100%",
    },
    measure: (m) => m.perfectModes,
  },
  {
    id: "speed-quiz-ace",
    group: "game",
    rarity: "rare",
    slug: "speed-quiz-ace",
    target: 45,
    unit: "answers",
    name: { vi: "Cao thủ đố nhanh", en: "Speed Quiz Ace", zh: "极速答手" },
    how: {
      vi: "Đạt 45 câu đúng trong một lượt Speed Quiz",
      en: "Answer 45 correctly in one Speed Quiz round",
      zh: "在一局极速问答中答对 45 题",
    },
    measure: (m) => m.bestSpeedScore,
  },
  {
    id: "the-grand-champion",
    group: "game",
    rarity: "legendary",
    slug: "the-grand-champion",
    target: ALL_ROUNDS,
    unit: "games",
    name: { vi: "Đại cao thủ", en: "The Grand Champion", zh: "至尊王者" },
    how: {
      vi: "Đạt 100% chính xác ở cả 9 trò chơi",
      en: "Score 100% in all nine games",
      zh: "9 个游戏全部拿到 100%",
    },
    measure: (m) => m.perfectModes,
  },
  {
    id: "ultimate-challenge",
    group: "game",
    rarity: "epic",
    slug: "ultimate-challenge",
    target: ALL_ROUNDS,
    unit: "games",
    name: { vi: "Thử thách tối thượng", en: "Ultimate Challenge", zh: "终极挑战" },
    how: {
      vi: "Đạt 100% chính xác ở mọi trò chơi",
      en: "Score 100% accuracy in every game",
      zh: "每个游戏都达到 100% 准确率",
    },
    measure: (m) => m.perfectModes,
  },
  {
    id: "context-legend",
    group: "game",
    rarity: "legendary",
    slug: "context-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại ngữ cảnh", en: "Context Legend", zh: "语境传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Context Choice",
      en: "Get 1,000 answers right in Context Choice",
      zh: "在语境选择模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.context,
  },
  {
    id: "listening-legend",
    group: "game",
    rarity: "legendary",
    slug: "listening-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại thính giác", en: "Listening Legend", zh: "听力传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Listen & Choose",
      en: "Get 1,000 answers right in Listen & Choose",
      zh: "在听音选择模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.listening,
  },
  {
    id: "matching-legend",
    group: "game",
    rarity: "legendary",
    slug: "matching-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại ghép đôi", en: "Matching Legend", zh: "配对传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Matching Pairs",
      en: "Get 1,000 answers right in Matching Pairs",
      zh: "在配对模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.memory,
  },
  {
    id: "meaning-legend",
    group: "game",
    rarity: "legendary",
    slug: "meaning-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại ngữ nghĩa", en: "Meaning Legend", zh: "释义传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Meaning Quiz",
      en: "Get 1,000 answers right in Meaning Quiz",
      zh: "在词义测验模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.choice,
  },
  {
    id: "missing-word-legend",
    group: "game",
    rarity: "legendary",
    slug: "missing-word-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại điền từ", en: "Missing Word Legend", zh: "填词传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Fill in the Blank",
      en: "Get 1,000 answers right in Fill in the Blank",
      zh: "在填词模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.fill,
  },
  {
    id: "scramble-legend",
    group: "game",
    rarity: "legendary",
    slug: "scramble-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại đảo chữ", en: "Scramble Legend", zh: "拼字传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Word Scramble",
      en: "Get 1,000 answers right in Word Scramble",
      zh: "在字母重组模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.scramble,
  },
  {
    id: "sentence-legend",
    group: "game",
    rarity: "legendary",
    slug: "sentence-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại xây dựng câu", en: "Sentence Legend", zh: "造句传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Sentence Builder",
      en: "Get 1,000 answers right in Sentence Builder",
      zh: "在造句模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.sentence,
  },
  {
    id: "speed-legend",
    group: "game",
    rarity: "legendary",
    slug: "speed-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại tốc độ", en: "Speed Legend", zh: "速度传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Speed Quiz",
      en: "Get 1,000 answers right in Speed Quiz",
      zh: "在极速问答模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.speed,
  },
  {
    id: "spelling-legend",
    group: "game",
    rarity: "legendary",
    slug: "spelling-legend",
    target: 1000,
    unit: "answers",
    name: { vi: "Huyền thoại chính tả", en: "Spelling Legend", zh: "拼写传奇" },
    how: {
      vi: "Trả lời đúng 1000 câu ở chế độ Spelling Challenge",
      en: "Get 1,000 answers right in Spelling Challenge",
      zh: "在拼写挑战模式答对 1000 题",
    },
    measure: (m) => m.modeCorrect.spelling,
  },

  /* ----------------------------------------------------------------- habit */
  {
    id: "weekend-warrior",
    group: "habit",
    rarity: "legendary",
    slug: "weekend-warrior",
    target: 4,
    unit: "weeks",
    name: { vi: "Chiến binh cuối tuần", en: "Weekend Warrior", zh: "周末战士" },
    how: {
      vi: "Học cả thứ Bảy và Chủ nhật trong 4 tuần liên tiếp",
      en: "Study on both Saturday and Sunday for four weeks in a row",
      zh: "连续 4 周的周六周日都学习",
    },
    measure: (m) => m.weekendRun,
  },
  {
    id: "early-bird",
    group: "habit",
    rarity: "rare",
    slug: "early-bird",
    target: 7,
    unit: "days",
    name: { vi: "Chim sớm", en: "Early Bird", zh: "早起鸟" },
    how: {
      vi: "Học trước 7 giờ sáng (4:00–7:00), trong 7 ngày",
      en: "Study before 7:00 AM (4:00–7:00 AM) for 7 days",
      zh: "连续7天在早上7点前学习（4:00–7:00）",
    },
    measure: (m) => m.earlyDays,
  },
  {
    id: "night-owl",
    group: "habit",
    rarity: "rare",
    slug: "night-owl",
    target: 7,
    unit: "days",
    name: { vi: "Cú đêm", en: "Night Owl", zh: "夜猫子" },
    how: {
      vi: "Học sau 10 giờ tối (22:00–4:00), trong 7 ngày",
      en: "Study late at night (10:00 PM–4:00 AM) for 7 days",
      zh: "连续7天在深夜学习（22:00–次日4:00）",
    },
    measure: (m) => m.lateDays,
  },
  {
    id: "daily-champion",
    group: "habit",
    rarity: "legendary",
    slug: "daily-champion",
    target: 7,
    unit: "days",
    name: { vi: "Nhà vô địch bền bỉ", en: "Daily Champion", zh: "每日冠军" },
    how: {
      vi: "Đạt đủ mục tiêu từ mới, ôn tập và ít nhất 3 lượt game mỗi ngày, 7 ngày liên tục",
      en: "Hit the new-word goal, review and play three rounds a day for seven days in a row",
      zh: "连续 7 天完成新词目标、复习并玩 3 局游戏",
    },
    measure: (m) => m.goalRun,
  },

  /* ---------------------------------------------------------------- review */
  {
    id: "first-review",
    group: "review",
    rarity: "common",
    slug: "first-review",
    target: 1,
    unit: "reviews",
    name: { vi: "Lần ôn tập đầu tiên", en: "First Review", zh: "首次复习" },
    how: {
      vi: "Ôn tập từ đầu tiên",
      en: "Review your first word",
      zh: "复习第一个单词",
    },
    measure: (m) => m.reviews,
  },
  {
    id: "memory-builder",
    group: "review",
    rarity: "rare",
    slug: "memory-builder",
    target: 100,
    unit: "reviews",
    name: { vi: "Vun đắp trí nhớ", en: "Memory Builder", zh: "记忆筑造者" },
    how: {
      vi: "Ôn tập 100 lượt",
      en: "Complete 100 reviews",
      zh: "完成 100 次复习",
    },
    measure: (m) => m.reviews,
  },
  {
    id: "recall-expert",
    group: "review",
    rarity: "epic",
    slug: "recall-expert",
    target: 1000,
    unit: "reviews",
    name: { vi: "Bậc thầy ghi nhớ", en: "Recall Expert", zh: "回忆大师" },
    how: {
      vi: "Ôn tập 1000 lượt",
      en: "Complete 1,000 reviews",
      zh: "完成 1000 次复习",
    },
    measure: (m) => m.reviews,
  },
  {
    id: "memory-champion",
    group: "review",
    rarity: "epic",
    slug: "memory-champion",
    target: 100,
    unit: "words",
    name: { vi: "Nhà vô địch trí nhớ", en: "Memory Champion", zh: "记忆冠军" },
    how: {
      vi: "Đưa 100 từ lên cấp độ 5",
      en: "Bring 100 words to round 5",
      zh: "让 100 个单词升到第 5 轮",
    },
    measure: (m) => m.wordsAtStep5,
  },
  {
    id: "nerver-forget",
    group: "review",
    rarity: "epic",
    slug: "nerver-forget",
    target: 100,
    unit: "reviews",
    name: { vi: "Không bao giờ quên", en: "Never Forget", zh: "永不相忘" },
    how: {
      vi: "Hoàn thành 100 lượt ôn tập đúng hạn",
      en: "Finish 100 reviews on time",
      zh: "按时完成 100 次复习",
    },
    measure: (m) => m.onTimeReviews,
  },
  {
    id: "perfect-memory",
    group: "review",
    rarity: "epic",
    slug: "perfect-memory",
    target: 50,
    unit: "answers",
    name: { vi: "Trí nhớ hoàn hảo", en: "Perfect Memory", zh: "完美记忆" },
    how: {
      vi: "Trả lời đúng 50 câu liên tiếp khi ôn tập",
      en: "Answer 50 review questions correctly in a row",
      zh: "复习时连续答对 50 题",
    },
    measure: (m) => m.bestReviewRun,
  },
  {
    id: "unbreakable-mind",
    group: "review",
    rarity: "legendary",
    slug: "unbreakable-mind",
    target: 1000,
    unit: "words",
    name: { vi: "Tâm trí bất khuất", en: "Unbreakable Mind", zh: "不屈心智" },
    how: {
      vi: "Đưa 1000 từ lên cấp độ 5",
      en: "Bring 1,000 words to round 5",
      zh: "让 1000 个单词升到第 5 轮",
    },
    measure: (m) => m.wordsAtStep5,
  },

  /* ------------------------------------------------------------------ word */
  {
    id: "first-word",
    group: "word",
    rarity: "common",
    slug: "first-word",
    target: 1,
    unit: "words",
    name: { vi: "Từ đầu tiên", en: "First Word", zh: "第一个单词" },
    how: {
      vi: "Học từ đầu tiên",
      en: "Learn your first word",
      zh: "学习第一个单词",
    },
    measure: (m) => m.learnedWords,
  },
  {
    id: "vocabulary-hunter",
    group: "word",
    rarity: "rare",
    slug: "vocabulary-hunter",
    target: 1000,
    unit: "words",
    name: { vi: "Thợ săn từ vựng", en: "Vocabulary Hunter", zh: "词汇猎人" },
    how: {
      vi: "Học 1000 từ",
      en: "Learn 1,000 words",
      zh: "学习 1000 个单词",
    },
    measure: (m) => m.learnedWords,
  },
  {
    id: "word-beginner",
    group: "word",
    rarity: "common",
    slug: "word-beginner",
    target: 100,
    unit: "words",
    name: { vi: "Tân binh từ vựng", en: "Word Beginner", zh: "词汇新兵" },
    how: {
      vi: "Học 100 từ",
      en: "Learn 100 words",
      zh: "学习 100 个单词",
    },
    measure: (m) => m.learnedWords,
  },
  {
    id: "word-collector",
    group: "word",
    rarity: "epic",
    slug: "word-collector",
    target: 3000,
    unit: "words",
    name: { vi: "Nhà sưu tầm từ vựng", en: "Word Collector", zh: "词汇收藏家" },
    how: {
      vi: "Học 3000 từ",
      en: "Learn 3,000 words",
      zh: "学习 3000 个单词",
    },
    measure: (m) => m.learnedWords,
  },
  {
    id: "word-explorer",
    group: "word",
    rarity: "rare",
    slug: "word-explorer",
    target: 500,
    unit: "words",
    name: { vi: "Nhà khám phá từ vựng", en: "Word Explorer", zh: "词汇探索者" },
    how: {
      vi: "Học 500 từ",
      en: "Learn 500 words",
      zh: "学习 500 个单词",
    },
    measure: (m) => m.learnedWords,
  },
  {
    id: "word-master",
    group: "word",
    rarity: "legendary",
    slug: "word-master",
    target: 5000,
    unit: "words",
    name: { vi: "Bậc thầy từ vựng", en: "Word Master", zh: "词汇大师" },
    how: {
      vi: "Học 5000 từ",
      en: "Learn 5,000 words",
      zh: "学习 5000 个单词",
    },
    measure: (m) => m.learnedWords,
  },

  /* --------------------------------------------------------------- special */
  {
    id: "all-round-learner",
    group: "special",
    rarity: "rare",
    slug: "all-round-learner",
    target: 3,
    unit: "steps",
    name: { vi: "Người học toàn diện", en: "All-round Learner", zh: "全能学习者" },
    how: {
      vi: "Học 100 từ, hoàn thành 50 lượt ôn tập và chơi 5 loại game khác nhau",
      en: "Learn 100 words, finish 50 reviews and play five different games",
      zh: "学 100 个单词、完成 50 次复习、玩 5 个不同游戏",
    },
    measure: (m) =>
      (m.learnedWords >= 100 ? 1 : 0) + (m.reviews >= 50 ? 1 : 0) + (m.playedModes >= 5 ? 1 : 0),
  },
  {
    id: "knowledge-seeker",
    group: "special",
    rarity: "epic",
    slug: "knowledge-seeker",
    target: 7,
    unit: "days",
    name: { vi: "Người tìm kiếm tri thức", en: "Knowledge Seeker", zh: "求知者" },
    how: {
      vi: "Học từ mới, ôn tập và chơi game mỗi ngày, 7 ngày liên tục",
      en: "Learn, review and play a game every day for seven days in a row",
      zh: "连续 7 天每天学习、复习并玩游戏",
    },
    measure: (m) => m.knowledgeRun,
  },
  {
    id: "learn-and-play",
    group: "special",
    rarity: "rare",
    slug: "learn-play",
    target: 2,
    unit: "steps",
    name: { vi: "Vừa học vừa chơi", en: "Learn & Play", zh: "学玩结合" },
    how: {
      vi: "Đưa 10 từ lên cấp 3 và hoàn thành 10 lượt chơi game",
      en: "Bring ten words to round 3 and finish ten game rounds",
      zh: "让 10 个单词升到第 3 轮并完成 10 局游戏",
    },
    measure: (m) => (m.wordsAtStep3 >= 10 ? 1 : 0) + (m.gamePlays >= 10 ? 1 : 0),
  },
  {
    id: "vocabulary-mythic",
    group: "special",
    rarity: "mythic",
    slug: "vocabulary-mythic",
    name: { vi: "Thần thoại từ vựng", en: "Vocabulary Mythic", zh: "词汇神话" },
    how: {
      vi: "Hoàn thành toàn bộ thành tựu nhóm Từ vựng",
      en: "Complete every Word achievement",
      zh: "完成所有词汇组成就",
    },
    unit: "achievements",
    mythic: { kind: "group", group: "word" },
  },
  {
    id: "streak-mythic",
    group: "special",
    rarity: "mythic",
    slug: "streak-mythic",
    name: { vi: "Thần thoại chuỗi ngày", en: "Streak Mythic", zh: "连胜神话" },
    how: {
      vi: "Hoàn thành toàn bộ thành tựu nhóm Chuỗi ngày",
      en: "Complete every Streak achievement",
      zh: "完成所有连胜组成就",
    },
    unit: "achievements",
    mythic: { kind: "group", group: "streak" },
  },
  {
    id: "gaming-mythic",
    group: "special",
    rarity: "mythic",
    slug: "gaming-mythic",
    name: { vi: "Thần thoại trò chơi", en: "Gaming Mythic", zh: "游戏神话" },
    how: {
      vi: "Hoàn thành toàn bộ thành tựu nhóm Trò chơi",
      en: "Complete every Game achievement",
      zh: "完成所有游戏组成就",
    },
    unit: "achievements",
    mythic: { kind: "group", group: "game" },
  },
  {
    id: "habit-mythic",
    group: "special",
    rarity: "mythic",
    slug: "habit-mythic",
    name: { vi: "Thần thoại thói quen", en: "Habit Mythic", zh: "习惯神话" },
    how: {
      vi: "Hoàn thành toàn bộ thành tựu nhóm Thói quen",
      en: "Complete every Habit achievement",
      zh: "完成所有习惯组成就",
    },
    unit: "achievements",
    mythic: { kind: "group", group: "habit" },
  },
  {
    id: "memory-mythic",
    group: "special",
    rarity: "mythic",
    slug: "memory-mythic",
    name: { vi: "Thần thoại trí nhớ", en: "Memory Mythic", zh: "记忆神话" },
    how: {
      vi: "Hoàn thành toàn bộ thành tựu nhóm Ôn tập",
      en: "Complete every Review achievement",
      zh: "完成所有复习组成就",
    },
    unit: "achievements",
    mythic: { kind: "group", group: "review" },
  },
  {
    id: "mythic-harmony",
    group: "special",
    rarity: "mythic",
    slug: "mythic-harmony",
    name: { vi: "Sự hài hòa thần thoại", en: "Mythic Harmony", zh: "神话共鸣" },
    how: {
      vi: "Đạt cả Thần thoại từ vựng và Thần thoại trò chơi",
      en: "Attain both Vocabulary Mythic and Gaming Mythic",
      zh: "达成词汇神话与游戏神话",
    },
    unit: "achievements",
    mythic: { kind: "ids", ids: ["vocabulary-mythic", "gaming-mythic"] },
  },
  {
    id: "mythic-all-star",
    group: "special",
    rarity: "mythic",
    slug: "mythic-all-star",
    name: { vi: "Siêu sao thần thoại", en: "Mythic All-Star", zh: "神话全明星" },
    how: {
      vi: "Hoàn thành tất cả thành tựu",
      en: "Complete every other achievement",
      zh: "完成其他所有成就",
    },
    unit: "achievements",
    mythic: { kind: "all" },
  },
];

/**
 * The catalogue as every screen reads it: one entry per plate, grouped by
 * section and ordered easy → hard inside each group. Ids never change, so the
 * stored claims keep matching whatever the display order becomes.
 */
export const ACHIEVEMENTS: AchievementDef[] = sortAchievements(CATALOGUE);

export const ACHIEVEMENT_MAP = new Map(ACHIEVEMENTS.map((def) => [def.id, def]));

/** Flattens a definition into the serialisable shape the screens render. */
export function toAchievementView(def: AchievementDef, list: AchievementDef[] = ACHIEVEMENTS): AchievementView {
  return {
    id: def.id,
    group: def.group,
    rarity: def.rarity,
    slug: def.slug,
    unit: def.unit,
    name: def.name,
    how: def.how,
    target: "target" in def ? def.target : mythicCost(def, list),
    mythic: def.rarity === "mythic",
  };
}

export function toAchievementViews(list: AchievementDef[]): AchievementView[] {
  return list.map((def) => toAchievementView(def, list));
}

/** The untouched catalogue, used while a snapshot is still loading or for guests. */
export const ACHIEVEMENT_VIEWS: AchievementView[] = toAchievementViews(ACHIEVEMENTS);

/**
 * Merges an override's text over the authored one. An empty/missing field keeps
 * the catalogue value, so clearing a box in the admin form is a revert, not a
 * blank label.
 */
function mergeText(base: Text, patch?: Partial<Text>): Text {
  if (!patch) return base;
  return {
    vi: patch.vi?.trim() || base.vi,
    en: patch.en?.trim() || base.en,
    zh: patch.zh?.trim() || base.zh,
  };
}

/**
 * Applies the admin manager's edits on top of the code catalogue. Deleted plates
 * are dropped, renamed/reworded ones keep their id (and their claims), and the
 * list is re-sorted because rarity or a target can change the easy → hard order.
 */
export function applyAchievementOverrides(
  list: AchievementDef[],
  overrides: AchievementOverride[]
): AchievementDef[] {
  if (!overrides.length) return list;
  const byId = new Map(overrides.map((override) => [override.id, override]));
  const merged: AchievementDef[] = [];

  for (const def of list) {
    const override = byId.get(def.id);
    if (!override) {
      merged.push(def);
      continue;
    }
    if (override.deleted) continue;

    const next = {
      ...def,
      name: mergeText(def.name, override.name),
      how: mergeText(def.how, override.how),
    } as AchievementDef;

    if (typeof override.target === "number" && "target" in next && Number.isFinite(override.target)) {
      next.target = Math.max(1, Math.round(override.target));
    }
    // Mythic plates keep their rarity: the gold art and the "counts plates" rule
    // are what make them mythic.
    if (override.rarity && next.rarity !== "mythic" && override.rarity !== "mythic") {
      next.rarity = override.rarity;
    }
    merged.push(next);
  }

  return sortAchievements(merged);
}

/**
 * How far every goal has come, plus whether it is ready to be claimed.
 * `unlocked` is the map of claimed ids → ISO claim time. `catalogue` is the
 * effective list (defaults to the code catalogue, admin-edited otherwise), so a
 * deleted plate also stops counting toward mythic goals.
 */
export function evaluateAchievements(
  input: AchievementInput,
  unlocked: Record<string, string> = {},
  catalogue: AchievementDef[] = ACHIEVEMENTS
): AchievementState[] {
  const metrics = achievementMetrics(input);
  const evaluated = new Map<string, { progress: number; target: number; completed: boolean }>();
  const byId = new Map(catalogue.map((def) => [def.id, def]));

  for (const def of catalogue) {
    if (!("measure" in def)) continue;
    const raw = def.measure(metrics);
    const value = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    evaluated.set(def.id, {
      progress: Math.min(value, def.target),
      target: def.target,
      completed: value >= def.target,
    });
  }

  // Mythic plates count other plates, and one of them (harmony) counts mythic
  // plates, so they are resolved depth-first with a memo instead of in table order.
  const resolving = new Set<string>();

  const resolve = (id: string): { progress: number; target: number; completed: boolean } => {
    const solved = evaluated.get(id);
    if (solved) return solved;
    const def = byId.get(id);
    if (!def || !("mythic" in def) || resolving.has(id)) {
      return { progress: 0, target: 1, completed: false };
    }
    resolving.add(id);
    const ref = def.mythic;
    let required: string[];
    if (ref.kind === "all") {
      // "Every other achievement" includes the other mythic plates: 53 of the
      // 54 plates, not just the 47 plain goals.
      required = catalogue.filter((item) => item.id !== def.id).map((item) => item.id);
    } else if (ref.kind === "group") {
      required = catalogue.filter((item) => !("mythic" in item) && item.group === ref.group).map(
        (item) => item.id
      );
    } else {
      required = ref.ids.filter((item) => byId.has(item));
    }
    const done = required.filter((item) => resolve(item).completed).length;
    const state = { progress: done, target: Math.max(1, required.length), completed: done >= required.length };
    resolving.delete(id);
    evaluated.set(id, state);
    return state;
  };

  return catalogue.map((def) => {
    const state = resolve(def.id);
    return {
      id: def.id,
      progress: state.progress,
      target: state.target,
      completed: state.completed,
      unlockedAt: unlocked[def.id] ?? "",
    };
  });
}

/** Claimable = goal reached and not earned yet. */
export function isClaimable(state: AchievementState | undefined) {
  return Boolean(state && state.completed && !state.unlockedAt);
}
