export type Level = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export type WordType = "word" | "phrase" | "idiom" | "phrasal-verb";

/** Normalised part-of-speech bucket used by the session filters. */
export type PosClass = "noun" | "verb" | "adjective" | "adverb" | "other";

export type Source = "oxford" | "cefr" | "curated" | "manual" | "seed";

export interface Word {
  id: string;
  word: string;
  phoneticUs: string;
  phoneticUk: string;
  meaning: string;
  /** Cached translations of `meaning`, filled by the localize API. */
  meaningEn?: string;
  meaningZh?: string;
  definition: string;
  example: string;
  exampleTranslation: string;
  level: Level;
  topic: string;
  partOfSpeech: string;
  posClass?: PosClass;
  type: WordType;
  imageUrl: string;
  imageCredit: string;
  audioUs: string;
  audioUk: string;
  synonyms: string[];
  antonyms: string[];
  collocations: string[];
  source: Source;
  createdAt: string;
  /** True when the row came from the signed-in account's own collection. */
  personal?: boolean;
}

export interface WordProgress {
  wordId: string;
  step: number;
  mastered: boolean;
  learnedAt: string;
  lastReviewedAt: string;
  nextReviewAt: string;
  timesCorrect: number;
  timesWrong: number;
  lastResult?: "correct" | "wrong";
  /**
   * After a wrong answer the word drops one round. This remembers the round it
   * fell from, so a correct answer puts it back on a short 1-hour check.
   */
  recoveryStep?: number;
  /** Cached metadata so dashboards do not need to re-fetch every learned word. */
  level?: Level;
  topic?: string;
  word?: string;
}

export interface StudyLog {
  date: string;
  newWords: number;
  reviews: number;
  correct: number;
  wrong: number;
  /** Spelling (retype) attempts, tracked separately from meaning accuracy. */
  spellingCorrect?: number;
  spellingWrong?: number;
  /** Game rounds finished today; one answer-strewn session counts once. */
  games?: number;
  /** Answers recorded by the Golden review flow (game drills excluded). */
  reviewAnswers?: number;
  /** Reviews answered while the word was already due, so habits stay honest. */
  onTime?: number;
  /** Answers given in the 04:00–07:00 window (early-bird habit). */
  early?: number;
  /** Answers given in the 22:00–04:00 window (night-owl habit). */
  late?: number;
  /** True when a missed day was repaired by completing a recovery challenge. */
  recovered?: boolean;
}

/**
 * Which words a screen reads: the shared dictionary, this account's own words,
 * both, or a slice of the account's progress — everything learned so far, the
 * words that finished round 5, or the ones whose review is due.
 */
export type CollectionScope = "all" | "system" | "personal" | "learned" | "mastered" | "due";

/** Progress-based scopes are read from the account's schedule, not from word data. */
export const PROGRESS_COLLECTIONS = ["learned", "mastered", "due"] as const;

export type ProgressCollection = (typeof PROGRESS_COLLECTIONS)[number];

export function isProgressCollection(scope: CollectionScope): scope is ProgressCollection {
  return (PROGRESS_COLLECTIONS as readonly CollectionScope[]).includes(scope);
}

/** ElevenLabs voices offered in Settings (ids live in the server env file). */
export type VoiceId = "roger" | "eric" | "daniel" | "sarah" | "jessica" | "alice";

export interface AppSettings {
  language: "vi" | "en" | "zh";
  accent: "us" | "uk";
  /** The ElevenLabs voice used for every word and example sentence. */
  voice: VoiceId;
  rate: number;
  dailyGoal: number;
  theme: "light" | "dark";
  /** Master output volume, applied on top of the voice and SFX levels. */
  masterVolume: number;
  /** Level of spoken audio (words, examples, TTS). */
  voiceVolume: number;
  /** Level of interface sound effects. */
  sfxVolume: number;
  /**
   * Skip remote word photos and show the topic icon instead. Off by default so
   * images load on any connection unless the learner opts in.
   */
  dataSaver: boolean;
}

/** Device-independent defaults; the server stores one copy per account. */
export const DEFAULT_SETTINGS: AppSettings = {
  language: "vi",
  accent: "us",
  voice: "roger",
  rate: 1,
  dailyGoal: 50,
  theme: "light",
  masterVolume: 1,
  voiceVolume: 1,
  sfxVolume: 1,
  dataSaver: false,
};

/** The signed-in account as the client sees it (never includes secrets). */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar: string;
  provider: "local" | "google";
  role: "user" | "admin";
  settings: AppSettings;
  createdAt: string;
}

export interface ProgressState {
  wordProgress: Record<string, WordProgress>;
  logs: Record<string, StudyLog>;
}

export const EMPTY_PROGRESS: ProgressState = { wordProgress: {}, logs: {} };

export interface WordFilters {
  q?: string;
  level?: Level | "all";
  /** A custom set of levels, e.g. a study package of A1 + A2 + B1. */
  levels?: Level[];
  topic?: string;
  type?: WordType | "all";
  pos?: PosClass | "all";
  source?: Source | "all";
  collection?: CollectionScope;
  /** Filter words belonging to a specific user deck. */
  deck?: string;
  page?: number;
  limit?: number;
  sort?: "az" | "za" | "level" | "newest";
}

export interface WordsResponse {
  words: Word[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  source: "mongodb" | "offline";
}

/** Admin reads both word collections; personal rows carry their owner. */
export type AdminWordScope = "all" | "dictionary" | "personal";

export interface AdminWord extends Word {
  collection: "dictionary" | "personal";
  ownerId?: string;
  ownerEmail?: string;
}

export interface AdminWordsResponse {
  words: AdminWord[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface UserDeck {
  id: string;
  userId: string;
  name: string;
  description: string;
  color: string;
  tags: string[];
  wordIds: string[];
  createdAt: string;
  updatedAt: string;
  wordCount?: number;
}

export type WordReportReason =
  | "wrong_meaning"
  | "broken_audio"
  | "typo"
  | "bad_example"
  | "wrong_topic"
  | "wrong_level"
  | "wrong_pos"
  | "wrong_image"
  | "wrong_level_topic"
  | "other";

export type WordRevisionAction = "create" | "update" | "bulk" | "delete" | "restore";

/** A saved snapshot of an admin edit, used by the history drawer and undo. */
export interface WordRevision {
  id: string;
  wordId: string;
  collection: "dictionary" | "personal";
  ownerId?: string;
  action: WordRevisionAction;
  actorId: string;
  actorEmail: string;
  summary: string;
  changedFields: string[];
  before: Partial<Word> | null;
  after: Partial<Word> | null;
  groupId?: string;
  createdAt: string;
}

export interface AdminWordHistoryResponse {
  revisions: WordRevision[];
}

/** Fields the bulk editor may rewrite across many rows at once. */
export interface AdminBulkWordPatch {
  level?: Level;
  topic?: string;
  type?: WordType;
  partOfSpeech?: string;
}

export interface AdminBulkWordTarget {
  id: string;
  ownerId?: string;
}

export interface AdminBulkWordsResult {
  updated: number;
  failed: number;
  groupId: string;
}

export interface AdminBulkDeleteResult {
  deleted: number;
  failed: number;
  groupId: string;
}

/* --------------------------------------------------------------- analytics */

export interface AnalyticsDailyPoint {
  date: string;
  activeUsers: number;
  newWords: number;
  reviews: number;
  correct: number;
  wrong: number;
}

export interface AnalyticsOverview {
  days: number;
  dau: number;
  mau: number;
  totalUsers: number;
  learners: number;
  totalNewWords: number;
  totalReviews: number;
  avgNewWords: number;
  retention7: number;
  retention30: number;
  eligible7: number;
  retained7: number;
  eligible30: number;
  retained30: number;
  daily: AnalyticsDailyPoint[];
}

export interface DifficultWord {
  wordId: string;
  word: string;
  level: string;
  topic: string;
  wrong: number;
  correct: number;
  attempts: number;
  learners: number;
  errorRate: number;
}

export interface DifficultWordsResponse {
  words: DifficultWord[];
  minAttempts: number;
}

export interface DropoffLevelRow {
  level: string;
  users: number;
  inactive: number;
}

export interface DropoffStepRow {
  step: number;
  words: number;
  learners: number;
  stuck: number;
}

export interface DropoffAnalysis {
  levels: DropoffLevelRow[];
  steps: DropoffStepRow[];
  postWrong: {
    inactiveUsers: number;
    abandonedAfterWrong: number;
    rate: number;
    windowDays: number;
  };
  totals: {
    learnersWithProgress: number;
    learnedWords: number;
    masteredWords: number;
    completionRate: number;
  };
}

export type WordReportStatus = "pending" | "resolved" | "dismissed";

export interface WordReport {
  id: string;
  wordId: string;
  word: string;
  reason: WordReportReason;
  description: string;
  suggestedCorrection?: string;
  userId?: string;
  userEmail?: string;
  status: WordReportStatus;
  adminNote?: string;
  resolvedAt?: string;
  createdAt: string;
}

