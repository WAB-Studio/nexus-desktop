// studyAid's API, one function per endpoint. What needs an agent is not here: it is a flow (flows.ts). Neither is what
// the platform does itself: saving files. What goes also with no computer to work says so
// (`always`).
import type * as types from "studyaid-client/api";
import type * as bodies from "studyaid-client/api-bodies";
import type { LogEntry } from "studyaid-client/activity-log";
import type { Calculation } from "studyaid-client/calculator";
import type {
  AccountInfo, Art, ArtSlot, EnterBody, JoinBody, KnownTopic, MyCommunity, News, PathBody, PersonWithPaths, ProfileBody, PublicProfile, PublishedPath,
  ReportBody, StudyingNow, WeekBody,
} from "studyaid-client/community";
import type { Locale } from "studyaid-client/i18n";
import type { LearnState } from "studyaid-client/learn";
import type { Program } from "studyaid-client/programs";
import type { Playable } from "studyaid-client/speech";
import type { ConsoleEvent, TestsEvent } from "studyaid-client/stream-events";
import type { VersionedFile } from "studyaid-client/work-files";
import { platform, type Manner, type Url } from "../platform";
import { request, stream, url } from "./server";

type Body<K extends keyof typeof bodies> = bodies.Input<(typeof bodies)[K]>;
type Focus = Program<types.CourseView>[];

const get = <T>(address: Url) => request<T>("GET", address);
const post = <T = void>(address: Url, body: unknown = {}, manner?: Manner) => request<T>("POST", address, body, manner);
const put = <T = void>(address: Url, body: unknown, manner?: Manner) => request<T>("PUT", address, body, manner);
const ALWAYS: Manner = { always: true };

export const api = {
  /** `zone`: where the student's days are told, by its IANA name. `capybaraName`: null until they name it. */
  status: () => get<types.Status & { zone?: string; capybaraName?: string | null }>(url`/api/status`),
  profile: () => get<types.ProfileContent>(url`/api/profile`),
  saveProfile: (content: string) => put<types.ProfileContent>(url`/api/profile`, { content } satisfies Body<"ContentBody">),
  setLanguage: (language: Locale) => put(url`/api/settings/language`, { language } satisfies Body<"LanguageBody">, ALWAYS),
  setZone: (zone: string) => put(url`/api/settings/zone`, { zone }),
  nameCapybara: (name: string | null) => put(url`/api/settings/capybara`, { name }),
  /** Taking a copy and deleting are each client's (`platform.data`). */
  account: () => get<AccountInfo>(url`/api/account`),
  /** Makes a student of an account that is not one. */
  join: (body: bodies.Input<typeof JoinBody>) => post(url`/api/account/join`, body, ALWAYS),
  /** Newest first: `level` and the more severe ones; `before` pages to older rows. */
  logs: (level: types.LogLevel, before?: number) =>
    get<types.LogRow[]>(before ? url`/api/logs?level=${level}&before=${before}` : url`/api/logs?level=${level}`),
  /** The activity log (activityLog.ts). */
  log: (entries: LogEntry[]) => post(url`/api/log`, { entries } as Body<"LogBody">, { quiet: true, always: true }),

  dueCards: () => get<types.CardsDue>(url`/api/cards/due`),
  /** `text` and `context`: exactly those looked up, whose answer the card comes from. */
  saveCard: (card: Omit<Body<"SaveCardBody">, "source">) =>
    post<types.Card>(url`/api/cards`, { source: "lookup", ...card } satisfies Body<"SaveCardBody">),
  /** `key`: of this review, the same when it is sent again. */
  reviewCard: (id: string, review: Body<"CardReviewBody">) => post(url`/api/cards/${id}/review`, review),
  /** The recording `recording`, said after the voice, which took `modelSeconds`. */
  shadowCard: (id: string, recording: string, modelSeconds?: number) =>
    post<types.Shadowing>(url`/api/cards/${id}/shadow`, { recording, modelSeconds } satisfies Body<"CardShadowBody">),
  removeCard: (id: string, wrong: boolean) => request<void>("DELETE", wrong ? url`/api/cards/${id}?wrong=1` : url`/api/cards/${id}`),
  /** As it was before it was removed. */
  restoreCard: (id: string) => post(url`/api/cards/${id}/restore`),

  /** Has something that is on screen said: `from`, where the server does it. */
  said: (from: Url, body: { text: string; language: string }) => post<Playable>(from, body, ALWAYS),
  /** What the screen that opens will need: a computer gets it ready. */
  prepare: (what: ("say" | "hear" | "agent")[]) => post(url`/api/work/prepare`, { what }),

  sound: (id: string) => get<types.SoundView>(url`/api/sounds/${id}`),
  /** One of a native speaker's, of the bank. */
  recording: (id: string) => get<types.BankRecording>(url`/api/bank/${id}`),

  curriculum: () => get<types.Curriculum>(url`/api/curriculum`),
  curriculumProgress: () => get<types.CurriculumProgress>(url`/api/curriculum/progress`),
  /** A course's manual; null until it is written. */
  manual: (track: string, level: number) => get<types.ManualView | null>(url`/api/manual/${track}/${level}`),
  curriculumHistory: () => get<types.SyllabusVersion[]>(url`/api/curriculum/history`),
  restoreCurriculum: (id: number) => post<types.CurriculumApplied>(url`/api/curriculum/history/${id}/restore`),
  /** Archives the program that holds `course` (a course key), or brings back the archived one that holds it, paused. */
  archiveProgram: (course: string, archived: boolean) =>
    post<types.CurriculumApplied>(url`/api/curriculum/programs/${archived ? "archive" : "unarchive"}`, {
      course,
    } satisfies Body<"ProgramBody">),

  curriculumAgent: () => get<types.CurriculumAgentState>(url`/api/curriculum/agent`),
  resetCurriculumAgent: () => post(url`/api/curriculum/agent/reset`),
  setAutoApply: (on: boolean) => put(url`/api/curriculum/agent/auto-apply`, { on } satisfies Body<"AutoApplyBody">),
  applyCurriculumProposal: (id: string) =>
    post<types.CurriculumApplied>(url`/api/curriculum/agent/proposal/${id}/apply`),
  dismissCurriculumProposal: (id: string) => post(url`/api/curriculum/agent/proposal/${id}/dismiss`),
  applyProfileProposal: (id: string) =>
    post<types.ProfileContent>(url`/api/curriculum/agent/profile-proposal/${id}/apply`),
  dismissProfileProposal: (id: string) => post(url`/api/curriculum/agent/profile-proposal/${id}/dismiss`),
  /** Asks the course designer to review all the student's work for weak spots: pending work, which the core starts. */
  reviewWeaknesses: () => post(url`/api/curriculum/agent/weakness-review`),

  /** Whether they are in it, their profile and tracks as others see them or would, and whom they blocked; every change answers it anew. */
  community: () => get<MyCommunity>(url`/api/community/me`),
  /** `told`: having just read that their week is seen too. */
  enterCommunity: (told: boolean) => put<MyCommunity>(url`/api/community/me/in`, { told } satisfies bodies.Input<typeof EnterBody>),
  leaveCommunity: () => request<MyCommunity>("DELETE", url`/api/community/me/in`, undefined, ALWAYS),
  /** With all that is said of it. */
  hidePath: (track: string, hidden: boolean) =>
    put<MyCommunity>(url`/api/community/me/paths/${track}`, { hidden } satisfies bodies.Input<typeof PathBody>),
  showWeek: (shown: boolean) => put<MyCommunity>(url`/api/community/me/week`, { shown } satisfies bodies.Input<typeof WeekBody>),
  communityNews: () => get<News>(url`/api/community/news`),
  known: () => get<KnownTopic[]>(url`/api/community/known`),
  person: (handle: string) => get<PublicProfile>(url`/api/community/people/${handle}`),
  publishedPath: (id: string) => get<PublishedPath>(url`/api/community/paths/${id}`),
  /** Asks the course designer to adapt it to the student: pending work, which the core starts. */
  adaptPath: (id: string) => post(url`/api/community/paths/${id}/adapt`),
  report: (report: bodies.Input<typeof ReportBody>) => post(url`/api/community/reports`, report),

  year: (year: number) => get<types.StudentYear>(url`/api/year?year=${year}`),
  weekly: () => get<types.WeeklyProgress>(url`/api/weekly`),
  restAdvice: (exercise: string) => get<types.RestAdvice>(url`/api/rest-advice?exercise=${exercise}`),
  restDecision: (
    { level, minutes, signals }: Extract<types.RestAdvice, { suggest: true }>,
    choice: "break" | "continue",
  ) => post(url`/api/rest-advice/decision`, { level, minutes, signals, choice } satisfies Body<"RestDecisionBody">),
  focus: () => get<Focus>(url`/api/focus`),
  focusBudget: () => get<types.FocusBudget>(url`/api/focus/budget`),
  setStudyHours: (hours: number | null) =>
    put<types.FocusBudget>(url`/api/focus/hours`, { hours } satisfies Body<"StudyHoursBody">),
  setPinned: (pinned: string[]) => put<Focus>(url`/api/focus/pinned`, { pinned } satisfies Body<"PinnedBody">),
  swapFocus: (out: string, incoming: string) =>
    post<Focus>(url`/api/focus/swap`, { out, in: incoming } satisfies Body<"SwapBody">),

  exercises: (page: number) => get<types.ExerciseList>(url`/api/exercises?page=${page}`),
  exercise: (id: string) => get<types.ExerciseDetail>(url`/api/exercises/${id}`),
  start: (id: string) => post(url`/api/exercises/${id}/start`),
  tree: (id: string) => get<types.TreeEntry[]>(url`/api/exercises/${id}/files`),
  file: (id: string, path: string) => get<VersionedFile>(url`/api/exercises/${id}/files/${path.split("/")}`),
  transcript: (id: string) => get<types.TranscriptEntry[]>(url`/api/exercises/${id}/transcript`),
  tutorStatus: (id: string) => get<types.TutorStatus>(url`/api/exercises/${id}/tutor`),
  /** Of an open one it is giving up. */
  viewSolution: (id: string, closed: boolean) => post<types.SolutionFiles>(url`/api/exercises/${id}/solution`, {}, { always: closed }),
  lastTests: (id: string) => get<types.TestsView>(url`/api/exercises/${id}/tests/last`),
  /** Every test, or only `test` (its card's ▶). */
  runTests: (id: string, test?: types.TestId, signal?: AbortSignal) =>
    stream<TestsEvent>(url`/api/exercises/${id}/tests`, { test } satisfies Body<"TestsBody">, { signal }),
  runCommand: (id: string, command: string, signal?: AbortSignal) =>
    stream<ConsoleEvent>(url`/api/exercises/${id}/console`, { command } satisfies Body<"CommandBody">, { signal }),
  /** Its stream says `stopped` once it has; without a run, nothing. */
  stopTests: (id: string) => request<void>("DELETE", url`/api/exercises/${id}/tests`, undefined, ALWAYS),
  stopCommand: (id: string) => request<void>("DELETE", url`/api/exercises/${id}/console`, undefined, ALWAYS),
  conversation: (id: string) => get<types.ConversationState>(url`/api/exercises/${id}/conversation`),
  calculations: (id: string) => get<Calculation[]>(url`/api/exercises/${id}/calculations`),
  addCalculation: (id: string, body: Body<"CalculationBody">) =>
    post<Calculation>(url`/api/exercises/${id}/calculations`, body),
  /** The text of what a part plays, to read once the exercise is closed. */
  heardPart: (id: string, part: string) => get<types.HeardPart>(url`/api/exercises/${id}/parts/${part}/heard`),
  /** Sends the capture of an image part: it becomes the part's answer, and an earlier one is kept. */
  addPartImage: (id: string, part: string, body: Body<"ImageBody">) =>
    post<types.Accepted>(url`/api/exercises/${id}/parts/${part}/image`, body),
  learn: (id: string) => get<LearnState>(url`/api/exercises/${id}/learn`),
  lessonHeard: (id: string, item: string, which: "first" | "follow-up") =>
    get<{ text: string; language: string }>(url`/api/exercises/${id}/lesson/${item}/${which}/heard`),
  finishLesson: (id: string) => post<LearnState>(url`/api/exercises/${id}/lesson/finish`),
  reopenExplanation: (id: string) => post<LearnState>(url`/api/exercises/${id}/explanation/reopen`),
  /** The answers of a closed diagnostic (finished or skipped): chosen, correct and why, per question. */
  diagnosticResults: (id: string) => get<types.DiagnosticResult[]>(url`/api/exercises/${id}/diagnostic-results`),

  generate: (track: string) =>
    post<types.GenerationRequested>(url`/api/generate`, { track } satisfies Body<"GenerateBody">),
  generation: () => get<types.GenerationSnapshot>(url`/api/generation`),
  recentNotifications: () => get<types.AppNotification[]>(url`/api/notifications/recent`),

  savePublicProfile: (profile: bodies.Input<typeof ProfileBody>) => put<MyCommunity>(url`/api/community/me`, profile),
  /** `null` takes it away. */
  setArt: (slot: ArtSlot, art: Art | null) => put<MyCommunity>(url`/api/community/me/art/${slot}`, { art }),
  /** The last drawing they have not decided on; the one before it is back. */
  discardDrawn: (slot: ArtSlot) => request<MyCommunity>("DELETE", url`/api/community/me/art/${slot}/drawn`),
  people: () => get<PersonWithPaths[]>(url`/api/community/people`),
  /** The others in it who are at an exercise now. */
  studying: () => get<StudyingNow[]>(url`/api/community/studying`),
  setBlocked: (handle: string, blocked: boolean) =>
    request<void>(blocked ? "PUT" : "DELETE", url`/api/community/people/${handle}/block`, undefined, ALWAYS),
};

const mediaUrl = (address: Url) => platform.server.media(address);

/** What `<audio>` and `<img>` take. */
export const media = {
  card: (id: string) => mediaUrl(url`/api/cards/${id}/audio`),
  recording: (id: string) => mediaUrl(url`/api/bank/${id}/audio`),
  /** `path`: the server's (`Playable.audio`). */
  said: (path: string) => mediaUrl({ path, shape: "said" }),
  part: (id: string, part: string) => mediaUrl(url`/api/exercises/${id}/parts/${part}/audio`),
  /** An image part's last capture; `v` (its event id) makes a new capture a new address. */
  partImage: (id: string, part: string, v: number) => mediaUrl(url`/api/exercises/${id}/parts/${part}/image?v=${v}`),
  /** A lesson case that plays. */
  lesson: (id: string, item: string, which: "first" | "follow-up") => mediaUrl(url`/api/exercises/${id}/lesson/${item}/${which}/audio`),
};

/** Query keys, in one place so invalidations match: each prefix refreshes what is under it. */
export const keys = {
  status: ["status"] as const,
  profile: ["profile"] as const,
  account: ["account"] as const,
  logs: (level: string) => ["logs", level] as const,
  curriculum: ["curriculum"] as const,
  curriculumProgress: ["curriculum", "progress"] as const,
  curriculumHistory: ["curriculum", "history"] as const,
  curriculumAgent: ["curriculum", "agent"] as const,
  /** Under curriculum: a syllabus change, which rewrites manuals, refreshes them. */
  manual: (track: string, level: number) => ["curriculum", "manual", track, level] as const,
  community: ["community"] as const,
  myCommunity: ["community", "me"] as const,
  person: (handle: string) => ["community", "people", handle] as const,
  publishedPath: (id: string) => ["community", "path", id] as const,
  exercises: ["exercises"] as const,
  /** The list's pages (open exercises and a page of the closed ones), apart from each exercise's id. */
  exerciseLists: ["exercises", "list"] as const,
  exerciseList: (page: number) => ["exercises", "list", page] as const,
  weekly: ["weekly"] as const,
  /** Under weekly: whatever refreshes the weekly plan refreshes the focus too. */
  focus: ["weekly", "focus"] as const,
  /** Under the focus: what refreshes the focus refreshes how it is sized. */
  focusBudget: ["weekly", "focus", "budget"] as const,
  exercise: (id: string) => ["exercises", id] as const,
  tree: (id: string) => ["exercises", id, "tree"] as const,
  file: (id: string, path: string) => ["exercises", id, "file", path] as const,
  transcript: (id: string) => ["exercises", id, "transcript"] as const,
  conversation: (id: string) => ["exercises", id, "conversation"] as const,
  tutorStatus: (id: string) => ["exercises", id, "tutor"] as const,
  lastTests: (id: string) => ["exercises", id, "tests"] as const,
  diagnosticResults: (id: string) => ["exercises", id, "diagnostic-results"] as const,
  heardPart: (id: string, part: string) => ["exercises", id, "heard", part] as const,
  calculations: (id: string) => ["exercises", id, "calculations"] as const,
  partImage: (id: string, part: string, v: number) => ["exercises", id, "image", part, v] as const,
  generation: ["generation"] as const,
  flows: ["flows"] as const,
  cardsDue: ["cards", "due"] as const,
  sound: (id: string) => ["sound", id] as const,
  recording: (id: string) => ["recording", id] as const,
  people: ["community", "people"] as const,
  studying: ["community", "studying"] as const,
  communityNews: ["community", "news"] as const,
  known: ["community", "known"] as const,
  year: (year: number) => ["year", year] as const,
};
