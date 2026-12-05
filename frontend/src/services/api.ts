/**
 * services/api.ts —— 前端唯一的后端出口（契约 §1 端点表 + §7 函数清单）。
 *
 * 规则（CONSTITUTION §3、AC-X4）：
 * - 端口/基址只在本文件出现一处（`API_BASE`），可被 `import.meta.env.VITE_API_BASE` 覆盖。
 * - 组件内禁止裸 `fetch`；音频/文件类也走本文件的 `fetchTtsAudio` / `fetchListeningAudio`。
 * - 后端统一 envelope `{"data": <payload>, "total"?: n}`，这里 unwrap；错误统一成 `ApiError`（中文文案）。
 * - 任何错误文本都会先做密钥脱敏，绝不把 AI key 带进 Error（契约 §3-P 末条、AC-C2）。
 */

import { ACCENT_VOICE } from '../types/ielts';
import type {
  AiKeyPresence,
  Analytics,
  AnalyticsQuery,
  AttemptDetail,
  AttemptListResult,
  AttemptSummary,
  AttemptsQuery,
  BackupList,
  BackupRestoreResult,
  Band,
  ChartData,
  FollowupsBody,
  FollowupsResult,
  GradingJob,
  HealthResponse,
  ListeningObjectiveReport,
  ListeningSet,
  ListeningSetsQuery,
  ListeningSetMeta,
  ListResult,
  Module,
  ModuleReport,
  ObjectiveAttemptBody,
  PlanDoneBody,
  PlanTodayResult,
  ProgressSummary,
  ProgressTrend,
  ReadingObjectiveReport,
  ReadingSet,
  ReadingSetsQuery,
  ReadingSetMeta,
  ReviewItem,
  ReviewQuery,
  Settings,
  SettingsPatch,
  SpeakingPrompt,
  SpeakingGradingJob,
  SpeakingReport,
  SpeakingSession,
  SpeakingSessionStart,
  SpeakingSet,
  SpeakingSetMeta,
  SpeakingTurnInput,
  SpeakingTurnResult,
  SparringLevel,
  SparringSession,
  SparringSessionStart,
  SparringTopic,
  SparringTopicMeta,
  SparringTurnResult,
  StartSparringBody,
  SnapshotRow,
  StartSpeakingBody,
  TtsVoice,
  TrashItem,
  TrashListResult,
  VocabAddBody,
  VocabExportFormat,
  VocabNote,
  WordInfo,
  Accent,
  WritingAttemptBody,
  WritingGradingJob,
  WritingReport,
  WritingTask,
  WritingTask1,
  WritingTaskKind,
  WritingTasksQuery,
  ContentJob,
  GenerateContentBody,
  DiagnosticEventList,
  DiagnosticSummary,
  ExamSession,
  ExamSets,
  ImportReport,
  PortableEnvelope,
  SrsGrade,
} from '../types/ielts';

// ============================================================
// 基址（AC-X4：唯一一处端口）
// ============================================================

/** 默认本地 sidecar 地址。端口只在这里出现一次。 */
const DEFAULT_API_BASE = 'http://127.0.0.1:8765/api';

/**
 * `vite-env.d.ts` 不归本 agent，所以这里用局部 cast 读 env，不依赖 `ImportMetaEnv` 是否被加宽。
 * 若想让 `import.meta.env.VITE_API_BASE` 有强类型，请由 ui/pkg 在 `src/vite-env.d.ts` 追加：
 *   interface ImportMetaEnv { readonly VITE_API_BASE?: string }
 */
type AppEnv = { VITE_API_BASE?: string | undefined };

/**
 * 必须把 `import.meta.env` 写成完整表达式：Vite 靠**静态替换**认这个表达式。
 * 先 `const meta = import.meta` 再 `meta.env` 会让替换失效，dev 里拿到 undefined，
 * `VITE_API_BASE` 设了也不生效（7e 实拍想让页面连隔离 sidecar 时踩到的）。
 */
const ENV = import.meta.env as unknown as AppEnv;

/** 允许传 `http://host:port` 或 `http://host:port/api`，统一补齐 `/api` 后缀。 */
function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_API_BASE;
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
}

/** 全应用唯一基址。 */
export const API_BASE: string = normalizeBase(ENV.VITE_API_BASE ?? '');

/** 拼绝对 URL（`apiUrl('/health')` → `${API_BASE}/health`）。 */
export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

// ============================================================
// 错误
// ============================================================

/** HTTP/网络错误的统一表示；`message` 恒为简体中文可读文本。 */
export class ApiError extends Error {
  /** 0 = 没连上后端（网络/未启动）；其余为 HTTP 状态码。 */
  readonly status: number;
  /** 契约 §0 的机器码，如 `tts_unavailable`。 */
  readonly code: string | null;
  /** 后端 `detail` 原文（已脱敏）。 */
  readonly detail: string;

  constructor(message: string, status: number, code: string | null = null, detail?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail ?? message;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/**
 * 动作失败的文案选择（契约 §14.4 / CONSTITUTION §3）。
 *
 * 4xx 是后端**有意拦住**这个动作（无快照不许清除、名字不在白名单、本机找不到这份备份），
 * 它的 detail 本身就是下一步指引，再套一层「请求失败 409：」会把护栏说成系统故障；
 * 5xx 与网络失败则相反 —— 那真的是故障，状态码要留着。
 */
export function describeActionError(error: unknown, fallback: string): string {
  if (isApiError(error) && error.status >= 400 && error.status < 500 && error.detail) return error.detail;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: string }).name === 'AbortError'
  );
}

/** 音频/AI 依赖服务不可用（AC-L1b：界面显示「音频不可用，可看原文精读」）。 */
export function isServiceUnavailable(error: unknown): boolean {
  return isApiError(error) && (error.status === 503 || error.code === 'tts_unavailable' || error.code === 'audio_unavailable');
}

/** 密钥永远不得出现在错误里（契约 §3-P）。除通用形态外，还会替换调用方显式传入的值。 */
const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-[A-Za-z0-9_.\-]{4,}/gi,
  /Bearer\s+[A-Za-z0-9._\-]{4,}/gi,
  /((?:api[_-]?key|apikey|openai[_-]?key)["']?\s*[:=]\s*)["']?[^\s"',}]{4,}["']?/gi,
];

function scrubSecret(text: string, extra: readonly string[] = []): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (_matched, p1?: string) => (p1 ? `${p1}[已隐藏]` : '[已隐藏]'));
  }
  for (const secret of extra) {
    if (typeof secret === 'string' && secret.length >= 4 && out.includes(secret)) {
      out = out.split(secret).join('[已隐藏]');
    }
  }
  return out;
}

/** 把任意异常转成中文可读的 Error（网络失败不给浏览器原文，AC-G1/AC-S3）。 */
export function toReadableError(error: unknown, redact: readonly string[] = []): Error {
  if (isAbortError(error)) return error as Error;
  if (error instanceof ApiError) return error;
  const raw = error instanceof Error ? error.message : String(error ?? '未知错误');
  return new ApiError(scrubSecret(`请求失败：${raw}`, redact), 0, null, scrubSecret(raw, redact));
}

// ============================================================
// fetch 基础设施（envelope unwrap + 中文错误）
// ============================================================

export interface ApiRequestOptions {
  signal?: AbortSignal;
  /** 需要额外从错误文本里抹掉的字符串（如用户刚提交的 AI key）。 */
  redact?: readonly string[];
}

const JSON_HEADERS: Readonly<Record<string, string>> = { 'Content-Type': 'application/json' };

async function send(url: string, init: RequestInit, opts?: ApiRequestOptions): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: opts?.signal });
  } catch (error) {
    if (isAbortError(error) || opts?.signal?.aborted) throw error;
    // 浏览器原生只给 "Failed to fetch"，对排查毫无帮助，这里换成可读的原因
    throw new ApiError('无法连接后端服务（后端未启动或请求被拦截）', 0, 'network_error', 'Failed to fetch');
  }
}

async function toApiError(res: Response, redact: readonly string[]): Promise<ApiError> {
  let detail = res.statusText || '请求失败';
  let code: string | null = null;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object') {
      const rec = body as Record<string, unknown>;
      if (rec.detail !== undefined && rec.detail !== null) {
        detail = typeof rec.detail === 'string' ? rec.detail : JSON.stringify(rec.detail);
      }
      if (typeof rec.code === 'string') code = rec.code;
    }
  } catch {
    /* 响应体不是 JSON（如 502 的 HTML），保留 statusText */
  }
  const safeDetail = scrubSecret(detail, redact);
  return new ApiError(`请求失败 ${res.status}：${safeDetail}`, res.status, code, safeDetail);
}

/** 拿到未 unwrap 的 envelope，供需要顶层 `total` 的端点使用。 */
async function fetchEnvelope<T>(
  url: string,
  init: RequestInit = {},
  opts?: ApiRequestOptions,
): Promise<{ data: T; total?: number }> {
  const redact = opts?.redact ?? [];
  const res = await send(url, init, opts);
  if (!res.ok) throw await toApiError(res, redact);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError(`请求失败 ${res.status}：后端返回了无法解析的内容`, res.status, 'invalid_json');
  }
  if (body && typeof body === 'object' && 'data' in body) {
    const env = body as { data: T; total?: number };
    return { data: env.data, total: typeof env.total === 'number' ? env.total : undefined };
  }
  return { data: body as T };
}

/** 契约 §0：除音频/文件外全部 `{data}`，这里统一 unwrap。 */
export async function fetchJson<T>(url: string, init: RequestInit = {}, opts?: ApiRequestOptions): Promise<T> {
  return (await fetchEnvelope<T>(url, init, opts)).data;
}

/** `data` 为 `{items,total}` 或直接是数组时统一取数组（后端两种都出现过，前端不该崩）。 */
async function fetchItems<T>(url: string, init: RequestInit = {}, opts?: ApiRequestOptions): Promise<T[]> {
  const data = await fetchJson<T[] | ListResult<T>>(url, init, opts);
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && Array.isArray((data as ListResult<T>).items)) {
    return (data as ListResult<T>).items;
  }
  return [];
}

async function fetchBlob(url: string, opts?: ApiRequestOptions): Promise<Blob> {
  const res = await send(url, { method: 'GET' }, opts);
  if (!res.ok) throw await toApiError(res, opts?.redact ?? []);
  return res.blob();
}

function postJson(body: unknown): RequestInit {
  return { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function patchJson(body: unknown): RequestInit {
  return { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function putJson(body: unknown): RequestInit {
  return { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(body) };
}

/** 只拼非空 query 参数。 */
function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    sp.set(key, String(value));
  }
  const out = sp.toString();
  return out ? `?${out}` : '';
}

const enc = encodeURIComponent;

// ============================================================
// 1. 健康 / 设置 / AI 密钥（#1–#5）
// ============================================================

/** #1 `GET /health`。`useBackendReady` 用它轮询（AC-G1）。 */
export function health(opts?: ApiRequestOptions): Promise<HealthResponse> {
  return fetchJson<HealthResponse>(apiUrl('/health'), {}, opts);
}

/** #2 `GET /settings`。 */
export function getSettings(opts?: ApiRequestOptions): Promise<Settings> {
  return fetchJson<Settings>(apiUrl('/settings'), {}, opts);
}

/** #3 `PATCH /settings`：只提交传入字段，未提供字段保持原值（AC-C1）。 */
export function patchSettings(patch: SettingsPatch, opts?: ApiRequestOptions): Promise<Settings> {
  return fetchJson<Settings>(apiUrl('/settings'), patchJson(patch), opts);
}

/** #4 `PUT /settings/ai-key`：key 只发不回显（AC-C2）。 */
export function setAiKey(key: string, opts?: ApiRequestOptions): Promise<AiKeyPresence> {
  return fetchJson<AiKeyPresence>(
    apiUrl('/settings/ai-key'),
    putJson({ key }),
    { ...opts, redact: [...(opts?.redact ?? []), key] },
  );
}

/** #5 `DELETE /settings/ai-key`。 */
export function clearAiKey(opts?: ApiRequestOptions): Promise<AiKeyPresence> {
  return fetchJson<AiKeyPresence>(apiUrl('/settings/ai-key'), { method: 'DELETE' }, opts);
}

// ============================================================
// 2. 口语（#6–#12）
// ============================================================

/** #6 `GET /speaking/sets?target_band=`。 */
export function speakingSets(targetBand?: Band | null, opts?: ApiRequestOptions): Promise<SpeakingSetMeta[]> {
  return fetchItems<SpeakingSetMeta>(apiUrl(`/speaking/sets${qs({ target_band: targetBand })}`), {}, opts);
}

/** #7 `GET /speaking/sets/{id}`。 */
export function speakingSet(id: string, opts?: ApiRequestOptions): Promise<SpeakingSet> {
  return fetchJson<SpeakingSet>(apiUrl(`/speaking/sets/${enc(id)}`), {}, opts);
}

/** #8 `POST /speaking/sessions`。 */
export function startSpeaking(body: StartSpeakingBody, opts?: ApiRequestOptions): Promise<SpeakingSessionStart> {
  return fetchJson<SpeakingSessionStart>(apiUrl('/speaking/sessions'), postJson(body), opts);
}

/** #9 `GET /speaking/sessions/{id}`。 */
export function getSpeakingSession(id: string, opts?: ApiRequestOptions): Promise<SpeakingSession> {
  return fetchJson<SpeakingSession>(apiUrl(`/speaking/sessions/${enc(id)}`), {}, opts);
}

/** 结构化入参 → 契约要求的 multipart（`audio` 或 `text` + `duration_sec`）。 */
export function buildSpeakingTurnForm(input: SpeakingTurnInput): FormData {
  const form = new FormData();
  if (input.audio) {
    form.append('audio', input.audio, 'speech.webm');
  } else if (input.text !== undefined) {
    form.append('text', input.text);
  } else {
    throw new ApiError('口语提交需要音频或文本二者之一', 400, 'missing_input');
  }
  if (typeof input.durationSec === 'number') form.append('duration_sec', String(input.durationSec));
  return form;
}

/**
 * #10 `POST /speaking/sessions/{id}/turn`（multipart）。
 * 既接受自组 `FormData`（契约 §7 的 `form` 形参），也接受结构化 `SpeakingTurnInput`。
 * 无音频/超大会得到 400/413，文案已含中文 detail（AC-S3）。
 */
export function postSpeakingTurn(
  id: string,
  form: FormData | SpeakingTurnInput,
  opts?: ApiRequestOptions,
): Promise<SpeakingTurnResult> {
  const body = form instanceof FormData ? form : buildSpeakingTurnForm(form);
  return fetchJson<SpeakingTurnResult>(apiUrl(`/speaking/sessions/${enc(id)}/turn`), { method: 'POST', body }, opts);
}

/** #11 `POST /speaking/sessions/{id}/assess`。 */
export function assessSpeaking(id: string, opts?: ApiRequestOptions): Promise<SpeakingReport> {
  return fetchJson<SpeakingReport>(apiUrl(`/speaking/sessions/${enc(id)}/assess`), { method: 'POST' }, opts);
}

/** #11b `POST /speaking/sessions/{id}/assess/async`：排队评分，立即拿到 job_id（契约 §10.6）。 */
export function assessSpeakingAsync(id: string, opts?: ApiRequestOptions): Promise<SpeakingGradingJob> {
  return fetchJson<SpeakingGradingJob>(
    apiUrl(`/speaking/sessions/${enc(id)}/assess/async`),
    { method: 'POST' },
    opts,
  );
}

/** #12 `POST /speaking/followups`（失败时后端回落预置追问，AC-S6）。 */
export function followups(body: FollowupsBody, opts?: ApiRequestOptions): Promise<FollowupsResult> {
  return fetchJson<FollowupsResult>(apiUrl('/speaking/followups'), postJson(body), opts);
}

// ============================================================
// 2-b. 1 对 1 口语陪练（契约 §16：§1 #51–#57）
// ============================================================

/** #51 `GET /sparring/topics?level=`。 */
export function sparringTopics(level?: SparringLevel | null, opts?: ApiRequestOptions): Promise<SparringTopicMeta[]> {
  return fetchItems<SparringTopicMeta>(apiUrl(`/sparring/topics${qs({ level })}`), {}, opts);
}

/** #52 `GET /sparring/topics/{id}`（全文，含开场白与预置追问）。 */
export function sparringTopic(id: string, opts?: ApiRequestOptions): Promise<SparringTopic> {
  return fetchJson<SparringTopic>(apiUrl(`/sparring/topics/${enc(id)}`), {}, opts);
}

/** #53 `POST /sparring/sessions`。 */
export function startSparring(body: StartSparringBody, opts?: ApiRequestOptions): Promise<SparringSessionStart> {
  return fetchJson<SparringSessionStart>(apiUrl('/sparring/sessions'), postJson(body), opts);
}

/** #54 `GET /sparring/sessions/{id}`（刷新/重开接回整段对话）。 */
export function getSparringSession(id: string, opts?: ApiRequestOptions): Promise<SparringSession> {
  return fetchJson<SparringSession>(apiUrl(`/sparring/sessions/${enc(id)}`), {}, opts);
}

/** #55 `POST /sparring/sessions/{id}/turn`（multipart：`audio` 或 `text` + `duration_sec`）。 */
export function postSparringTurn(
  id: string,
  form: FormData | SpeakingTurnInput,
  opts?: ApiRequestOptions,
): Promise<SparringTurnResult> {
  const body = form instanceof FormData ? form : buildSpeakingTurnForm(form);
  return fetchJson<SparringTurnResult>(
    apiUrl(`/sparring/sessions/${enc(id)}/turn`),
    { method: 'POST', body },
    opts,
  );
}

/** #56 `POST /sparring/sessions/{id}/assess`（同步；脚本与调试用）。 */
export function assessSparring(id: string, opts?: ApiRequestOptions): Promise<SpeakingReport> {
  return fetchJson<SpeakingReport>(apiUrl(`/sparring/sessions/${enc(id)}/assess`), { method: 'POST' }, opts);
}

/** #57 `POST /sparring/sessions/{id}/assess/async`：排队评分，立即拿到 job_id（§10.6）。 */
export function assessSparringAsync(id: string, opts?: ApiRequestOptions): Promise<SpeakingGradingJob> {
  return fetchJson<SpeakingGradingJob>(
    apiUrl(`/sparring/sessions/${enc(id)}/assess/async`),
    { method: 'POST' },
    opts,
  );
}

/** 契约 §1 说明：`POST /stt` 前端主流程不再直接调用，仅保留兜底复用。 */
export function postStt(blob: Blob, opts?: ApiRequestOptions): Promise<{ text: string; confidence: number }> {
  const form = new FormData();
  form.append('audio', blob, 'speech.webm');
  return fetchJson<{ text: string; confidence: number }>(apiUrl('/stt'), { method: 'POST', body: form }, opts);
}

// ============================================================
// 3. 听力（#13–#16）
// ============================================================

/** #13 `GET /listening/sets?accent=&kind=`。 */
export function listeningSets(query: ListeningSetsQuery = {}, opts?: ApiRequestOptions): Promise<ListeningSetMeta[]> {
  return fetchItems<ListeningSetMeta>(apiUrl(`/listening/sets${qs({ accent: query.accent, kind: query.kind })}`), {}, opts);
}

/** #14 `GET /listening/sets/{id}`（响应不含答案，契约 §2-L）。 */
export function listeningSet(id: string, opts?: ApiRequestOptions): Promise<ListeningSet> {
  return fetchJson<ListeningSet>(apiUrl(`/listening/sets/${enc(id)}`), {}, opts);
}

/** #15 音频 URL（给 `<audio src>` 用；无法暴露 503，播放失败请改用 `fetchListeningAudio`）。 */
export function listeningAudioUrl(id: string, accent?: Accent | null): string {
  return apiUrl(`/listening/sets/${enc(id)}/audio${qs({ accent })}`);
}

/** #15 音频字节流：503 时抛 `ApiError(code='tts_unavailable')`，供 AC-L1b 精读回落。 */
export function fetchListeningAudio(id: string, accent?: Accent | null, opts?: ApiRequestOptions): Promise<Blob> {
  return fetchBlob(listeningAudioUrl(id, accent), opts);
}

/** #16 `POST /listening/sets/{id}/attempt`（含 transcript）。 */
export function postListeningAttempt(
  id: string,
  body: ObjectiveAttemptBody,
  opts?: ApiRequestOptions,
): Promise<ListeningObjectiveReport> {
  return fetchJson<ListeningObjectiveReport>(apiUrl(`/listening/sets/${enc(id)}/attempt`), postJson(body), opts);
}

// ============================================================
// 4. 阅读（#17–#19）
// ============================================================

/** #17 `GET /reading/sets?level=`。 */
export function readingSets(query: ReadingSetsQuery = {}, opts?: ApiRequestOptions): Promise<ReadingSetMeta[]> {
  return fetchItems<ReadingSetMeta>(apiUrl(`/reading/sets${qs({ level: query.level })}`), {}, opts);
}

/** #18 `GET /reading/sets/{id}`（响应不含答案）。 */
export function readingSet(id: string, opts?: ApiRequestOptions): Promise<ReadingSet> {
  return fetchJson<ReadingSet>(apiUrl(`/reading/sets/${enc(id)}`), {}, opts);
}

/** #19 `POST /reading/sets/{id}/attempt`（到点自动提交时 `timed_out: true`，AC-R3）。 */
export function postReadingAttempt(
  id: string,
  body: ObjectiveAttemptBody,
  opts?: ApiRequestOptions,
): Promise<ReadingObjectiveReport> {
  return fetchJson<ReadingObjectiveReport>(apiUrl(`/reading/sets/${enc(id)}/attempt`), postJson(body), opts);
}

// ============================================================
// 5. 写作（#20–#22）
// ============================================================

/** 契约 §1 #20/AC-W1 写作 `chart.data`，§2-W 写作 `chart` 本身即数据；此处兼容两种形态。 */
function pickChartData(raw: unknown): ChartData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.type === 'string') return raw as ChartData;
  const nested = rec.data;
  if (nested && typeof nested === 'object' && typeof (nested as Record<string, unknown>).type === 'string') {
    return { ...rec, ...nested } as unknown as ChartData;
  }
  return undefined;
}

function normalizeWritingTask(task: WritingTask): WritingTask {
  if (task.task !== 'task1') return task;
  const chart = pickChartData(task.chart);
  if (!chart) return task;
  const normalized: WritingTask1 = { ...task, chart };
  return normalized;
}

/** #20 `GET /writing/tasks?module=task1|task2`。 */
export function writingTasks(query?: WritingTasksQuery, opts?: ApiRequestOptions): Promise<WritingTask[]> {
  const module: WritingTaskKind | undefined =
    typeof query === 'string' ? query : query && 'module' in query ? query.module : undefined;
  return fetchItems<WritingTask>(apiUrl(`/writing/tasks${qs({ module })}`), {}, opts).then((items) =>
    items.map(normalizeWritingTask),
  );
}

/** #21 `POST /writing/attempts`。 */
export function postWritingAttempt(body: WritingAttemptBody, opts?: ApiRequestOptions): Promise<WritingReport> {
  return fetchJson<WritingReport>(apiUrl('/writing/attempts'), postJson(body), opts);
}

/** #21b `POST /writing/attempts/async`：排队批改，立即拿到 job_id（契约 §10.6）。 */
export function postWritingAttemptAsync(
  body: WritingAttemptBody,
  opts?: ApiRequestOptions,
): Promise<WritingGradingJob> {
  return fetchJson<WritingGradingJob>(apiUrl('/writing/attempts/async'), postJson(body), opts);
}

/** #22b `GET /jobs/{job_id}`：轮询异步批改任务；成功时 `report` 即完整报告。 */
export function gradingJob<R extends ModuleReport = ModuleReport>(
  jobId: string,
  opts?: ApiRequestOptions,
): Promise<GradingJob<R>> {
  return fetchJson<GradingJob<R>>(apiUrl(`/jobs/${enc(jobId)}`), {}, opts);
}

/** #22c `GET /jobs?status=active`：仍未完成的批改任务（离开页面后找回用）。 */
export function gradingJobs(
  query: { status?: 'all' | 'active'; limit?: number } = {},
  opts?: ApiRequestOptions,
): Promise<GradingJob[]> {
  return fetchItems<GradingJob>(apiUrl(`/jobs${qs({ status: query.status, limit: query.limit })}`), {}, opts);
}

/** #22 `GET /writing/attempts/{id}`。 */
export function writingAttempt(id: string, opts?: ApiRequestOptions): Promise<WritingReport> {
  return fetchJson<WritingReport>(apiUrl(`/writing/attempts/${enc(id)}`), {}, opts);
}

// ============================================================
// 6. 记录 / 进度 / 计划（#23–#30）
// ============================================================

/** #23 `GET /attempts?module=&limit=&offset=`。 */
export async function attempts(query: AttemptsQuery = {}, opts?: ApiRequestOptions): Promise<AttemptListResult> {
  const { data, total } = await fetchEnvelope<AttemptSummary[] | ListResult<AttemptSummary>>(
    apiUrl(`/attempts${qs({ module: query.module, limit: query.limit, offset: query.offset })}`),
    {},
    opts,
  );
  const items = Array.isArray(data) ? data : data.items ?? [];
  const fromPayload = Array.isArray(data) ? undefined : data.total;
  return { items, total: fromPayload ?? total ?? items.length };
}

/** #24 `GET /attempts/{id}`。 */
export function attempt(id: string, opts?: ApiRequestOptions): Promise<AttemptDetail> {
  return fetchJson<AttemptDetail>(apiUrl(`/attempts/${enc(id)}`), {}, opts);
}

/** #25 `DELETE /attempts/{id}`（软删进回收站，§14.4；后端会重算趋势，FR-P4）。 */
export function deleteAttempt(id: string, opts?: ApiRequestOptions): Promise<{ deleted: boolean }> {
  return fetchJson<{ deleted: boolean }>(apiUrl(`/attempts/${enc(id)}`), { method: 'DELETE' }, opts);
}

/** #45 `GET /attempts/trash`（§14.4：摘要 + `deleted_at`，够决定恢复还是清除）。 */
export async function trashAttempts(
  query: AttemptsQuery = {},
  opts?: ApiRequestOptions,
): Promise<TrashListResult> {
  const { data, total } = await fetchEnvelope<TrashItem[] | ListResult<TrashItem>>(
    apiUrl(`/attempts/trash${qs({ module: query.module, limit: query.limit, offset: query.offset })}`),
    {},
    opts,
  );
  const items = Array.isArray(data) ? data : data.items ?? [];
  const fromPayload = Array.isArray(data) ? undefined : data.total;
  return { items, total: fromPayload ?? total ?? items.length };
}

/** #46 `POST /attempts/{id}/restore`（未删过的幂等 200）。 */
export function restoreAttempt(id: string, opts?: ApiRequestOptions): Promise<{ restored: boolean }> {
  return fetchJson<{ restored: boolean }>(apiUrl(`/attempts/${enc(id)}/restore`), { method: 'POST' }, opts);
}

/**
 * #47 `DELETE /attempts/{id}/purge`。
 * 本机零快照时后端给 409（§14.4：清除是不可逆动作，此刻必须先有退路），
 * 那句中文要原样给用户，别改写成「删除失败」。
 */
export function purgeAttempt(id: string, opts?: ApiRequestOptions): Promise<{ purged: boolean }> {
  return fetchJson<{ purged: boolean }>(apiUrl(`/attempts/${enc(id)}/purge`), { method: 'DELETE' }, opts);
}

/** #26 `GET /progress/summary`。 */
export function progressSummary(opts?: ApiRequestOptions): Promise<ProgressSummary> {
  return fetchJson<ProgressSummary>(apiUrl('/progress/summary'), {}, opts);
}

/** #27 `GET /progress/trend?module=&days=`。 */
export function progressTrend(query: { module?: Module; days?: number } = {}, opts?: ApiRequestOptions): Promise<ProgressTrend> {
  return fetchJson<ProgressTrend>(apiUrl(`/progress/trend${qs({ module: query.module, days: query.days })}`), {}, opts);
}

/** #28 `GET /progress/analytics?weeks=8`。 */
export function progressAnalytics(query: AnalyticsQuery = {}, opts?: ApiRequestOptions): Promise<Analytics> {
  return fetchJson<Analytics>(apiUrl(`/progress/analytics${qs({ weeks: query.weeks })}`), {}, opts);
}

/** #29 `GET /plan/today`。 */
export function planToday(opts?: ApiRequestOptions): Promise<PlanTodayResult> {
  return fetchJson<PlanTodayResult>(apiUrl('/plan/today'), {}, opts);
}

/** #30 `POST /plan/{task_id}/done`。 */
export function markPlanDone(id: string, done: boolean, opts?: ApiRequestOptions): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(apiUrl(`/plan/${enc(id)}/done`), postJson({ done } satisfies PlanDoneBody), opts);
}

// ============================================================
// 7. 错题本（#31–#33）
// ============================================================

/** #31 `GET /review/errors?module=&status=&error_type=`。 */
export function reviewErrors(query: ReviewQuery = {}, opts?: ApiRequestOptions): Promise<ReviewItem[]> {
  return fetchItems<ReviewItem>(
    apiUrl(`/review/errors${qs({ module: query.module, status: query.status, error_type: query.error_type })}`),
    {},
    opts,
  );
}

/** #32 `POST /review/{id}/resolve`（手动「已掌握」，FR-V2）。 */
export function resolveReview(id: string, opts?: ApiRequestOptions): Promise<{ status: string }> {
  return fetchJson<{ status: string }>(apiUrl(`/review/${enc(id)}/resolve`), { method: 'POST' }, opts);
}

/** #33 `DELETE /review/{id}`。 */
export function deleteReview(id: string, opts?: ApiRequestOptions): Promise<{ deleted: boolean }> {
  return fetchJson<{ deleted: boolean }>(apiUrl(`/review/${enc(id)}`), { method: 'DELETE' }, opts);
}

// ============================================================
// 8. 词汇（#34–#38）
// ============================================================

/** #34 `GET /vocab?word=`。 */
export function wordInfo(word: string, opts?: ApiRequestOptions): Promise<WordInfo> {
  return fetchJson<WordInfo>(apiUrl(`/vocab${qs({ word })}`), {}, opts);
}

/** #35 `POST /vocab`。 */
export function addVocab(body: VocabAddBody, opts?: ApiRequestOptions): Promise<VocabNote> {
  return fetchJson<VocabNote>(apiUrl('/vocab'), postJson(body), opts);
}

/** #36 `GET /vocab`。 */
export function vocabList(opts?: ApiRequestOptions): Promise<VocabNote[]> {
  return fetchItems<VocabNote>(apiUrl('/vocab'), {}, opts);
}

/** #37 `DELETE /vocab/{word}`。 */
export function removeVocab(word: string, opts?: ApiRequestOptions): Promise<{ deleted: boolean }> {
  return fetchJson<{ deleted: boolean }>(apiUrl(`/vocab/${enc(word)}`), { method: 'DELETE' }, opts);
}

/** #38 导出 URL（CSV / Anki TSV；文件响应不走 envelope）。 */
export function vocabExportUrl(format: VocabExportFormat = 'csv'): string {
  return apiUrl(`/vocab/export${qs({ format })}`);
}

/** #39b `GET /vocab/due`（§19：今日待复习队列）。 */
export function vocabDue(opts?: ApiRequestOptions): Promise<ListResult<VocabNote>> {
  return fetchJson<ListResult<VocabNote>>(apiUrl('/vocab/due'), {}, opts);
}

/** #39c `POST /vocab/{word}/review`（§19：四档推进 SRS）。 */
export function reviewVocab(word: string, grade: SrsGrade, opts?: ApiRequestOptions): Promise<VocabNote> {
  return fetchJson<VocabNote>(apiUrl(`/vocab/${enc(word)}/review`), postJson({ grade }), opts);
}

// ============================================================
// 9. TTS（#39）
// ============================================================

export interface TtsOptions {
  voice?: TtsVoice | null;
  speed?: number | null;
  accent?: Accent | null;
}

/** `voice` 缺省时由 `accent` 推导默认音色（FR-L1 两种口音，映射表来自 types/ielts）。 */
export function resolveVoice(options: TtsOptions = {}): TtsVoice | undefined {
  if (options.voice) return options.voice;
  if (options.accent) return ACCENT_VOICE[options.accent];
  return undefined;
}

/** #39 `GET /tts?text=&voice=&speed=` 的 URL（不走 envelope，仅供 `<audio src>`）。 */
export function ttsUrl(text: string, options: TtsOptions = {}): string {
  return apiUrl(`/tts${qs({ text, voice: resolveVoice(options), speed: options.speed })}`);
}

/**
 * #39 音频字节流。合成失败（断网）时后端返回 503 `{code:"tts_unavailable"}`，
 * 这里抛 `ApiError`，调用方用 `isServiceUnavailable()` 判断并显示「音频不可用」（AC-L1b）。
 */
export function fetchTtsAudio(text: string, options: TtsOptions = {}, opts?: ApiRequestOptions): Promise<Blob> {
  return fetchBlob(ttsUrl(text, options), opts);
}

/** 题面音频 URL（口语考官提问，契约 §2-S `audio_url` 同源）。 */
export function speakingAudioUrl(prompt: Pick<SpeakingPrompt, 'text'>, options: TtsOptions = {}): string {
  return ttsUrl(prompt.text, options);
}

// ============================================================
// 10. 草稿副本（#48–#50，契约 §14.5）
// ============================================================

/** 学习库里那一行草稿（第二份副本）。 */
export interface DraftCopy {
  key: string;
  value: string;
  updated_at: string;
}

export interface DraftWriteResult {
  key: string;
  updated_at: string;
  size: number;
}

/** #48 `PUT /drafts/{key}`。`savedAt` 是客户端毫秒时间戳，只进 payload；比较用的是服务端 `updated_at`。 */
export function putDraft(key: string, value: string, savedAt?: number): Promise<DraftWriteResult> {
  return fetchJson<DraftWriteResult>(
    apiUrl(`/drafts/${enc(key)}`),
    putJson({ value, ...(savedAt === undefined ? {} : { saved_at: savedAt }) }),
  );
}

/** #49 `GET /drafts/{key}`；没有副本时后端给 404（调用方用 `isNotFound` 判断，别当错误弹红）。 */
export function getDraft(key: string): Promise<DraftCopy> {
  return fetchJson<DraftCopy>(apiUrl(`/drafts/${enc(key)}`));
}

/** #50 `DELETE /drafts/{key}`（幂等）。 */
export function deleteDraft(key: string): Promise<{ cleared: boolean }> {
  return fetchJson<{ cleared: boolean }>(apiUrl(`/drafts/${enc(key)}`), { method: 'DELETE' });
}

/** 404 = 「远端没有这份草稿」，是正常答案而不是故障。 */
export function isNotFound(error: unknown): boolean {
  return isApiError(error) && error.status === 404;
}

// ============================================================
// 11. Wave 7 的数据入口（契约 §14.3、§14.8）
// ============================================================

/**
 * #42 `GET /backup`。`directory` 是本机路径 —— 全项目只有这一处允许把它显示给用户，
 * 且只显示不拼接：错误 detail 里一律不许出现路径（CONSTITUTION §3）。
 */
export function backups(opts?: ApiRequestOptions): Promise<BackupList> {
  return fetchJson<BackupList>(apiUrl('/backup'), {}, opts);
}

/** #43 `POST /backup`：返回新建的那一行 `manual` 快照。 */
export function createBackup(opts?: ApiRequestOptions): Promise<SnapshotRow> {
  return fetchJson<SnapshotRow>(apiUrl('/backup'), postJson({}), opts);
}

/**
 * #44 `POST /backup/{name}/restore`：本站唯一的破坏性写入。
 * 后端会先把当前库存成 `pre-restore` 副本再覆盖（§14.3），所以调用方成功后必须提示
 * 「其它页面的数据请重新读取」—— 结构可能随快照回到旧版本号。
 */
export function restoreBackup(name: string, opts?: ApiRequestOptions): Promise<BackupRestoreResult> {
  return fetchJson<BackupRestoreResult>(apiUrl(`/backup/${enc(name)}/restore`), { method: 'POST' }, opts);
}

// ============================================================
// 11b. Wave 10：结构化诊断事件（契约 §18.1，不读日志）
// ============================================================

/** #58 `GET /diagnostics/summary`。 */
export function diagnosticsSummary(opts?: ApiRequestOptions): Promise<DiagnosticSummary> {
  return fetchJson<DiagnosticSummary>(apiUrl('/diagnostics/summary'), {}, opts);
}

/** #59 `GET /diagnostics/events`。 */
export function diagnosticsEvents(
  query: { level?: string; tag?: string; limit?: number; offset?: number } = {},
  opts?: ApiRequestOptions,
): Promise<DiagnosticEventList> {
  return fetchJson<DiagnosticEventList>(apiUrl(`/diagnostics/events${qs({ ...query })}`), {}, opts);
}

/** #60 导出 URL（裸 JSON 文件响应，不走 envelope）。 */
export function diagnosticsExportUrl(): string {
  return apiUrl('/diagnostics/export');
}

// ============================================================
// 11c. Wave 10：可移植 JSON 导出/导入（契约 §18.2）
// ============================================================

/** #61 导出 URL（裸 JSON 文件响应）。 */
export function dataExportUrl(): string {
  return apiUrl('/data/export');
}

/** #62 `POST /data/import`；`dry_run=true` 只校验不写库。 */
export function importPortableData(
  body: { envelope: PortableEnvelope; dry_run?: boolean },
  opts?: ApiRequestOptions,
): Promise<ImportReport> {
  return fetchJson<ImportReport>(apiUrl('/data/import'), postJson(body), opts);
}

// ============================================================
// 11d. Wave 10d：全科模拟考试（契约 §20）
// ============================================================

/** #63 `GET /exam/sets`。 */
export function examSets(opts?: ApiRequestOptions): Promise<ExamSets> {
  return fetchJson<ExamSets>(apiUrl('/exam/sets'), {}, opts);
}

/** #64 `POST /exam/sessions`。 */
export function createExamSession(sets: Record<string, string>, opts?: ApiRequestOptions): Promise<ExamSession> {
  return fetchJson<ExamSession>(apiUrl('/exam/sessions'), postJson({ sets }), opts);
}

/** #65 `GET /exam/sessions/{id}`。 */
export function examSession(id: string, opts?: ApiRequestOptions): Promise<ExamSession> {
  return fetchJson<ExamSession>(apiUrl(`/exam/sessions/${enc(id)}`), {}, opts);
}

/** #66 `POST /exam/sessions/{id}/result`。 */
export function postExamResult(
  id: string,
  body: { module: string; attempt_id: string; band: number; duration_sec: number; approximate?: boolean },
  opts?: ApiRequestOptions,
): Promise<ExamSession> {
  return fetchJson<ExamSession>(apiUrl(`/exam/sessions/${enc(id)}/result`), postJson(body), opts);
}

/** #67 `POST /exam/sessions/{id}/finish`。 */
export function finishExam(id: string, opts?: ApiRequestOptions): Promise<ExamSession> {
  return fetchJson<ExamSession>(apiUrl(`/exam/sessions/${enc(id)}/finish`), { method: 'POST' }, opts);
}

/** #68 `GET /exam/sessions?limit=`。 */
export function examSessions(limit = 20, opts?: ApiRequestOptions): Promise<ListResult<ExamSession>> {
  return fetchJson<ListResult<ExamSession>>(apiUrl(`/exam/sessions${qs({ limit })}`), {}, opts);
}

// ============================================================
// 12. 题库生成（契约 §17：§1 行 40–41）
// ============================================================

/**
 * #40 `POST /content/generate`：排队生成，立即拿 `job_id`（§10.6 同规则）。
 * 离线时后端当场 503 `content_offline`（§17.2），不会排一个两分钟后才失败的队。
 */
export function generateContent(body: GenerateContentBody, opts?: ApiRequestOptions): Promise<ContentJob> {
  return fetchJson<ContentJob>(apiUrl('/content/generate'), postJson(body), opts);
}

/** #41 `GET /content/jobs/{job_id}`：与 `GET /jobs/{id}` 同形状的 JobView。 */
export function contentJob(jobId: string, opts?: ApiRequestOptions): Promise<ContentJob> {
  return fetchJson<ContentJob>(apiUrl(`/content/jobs/${enc(jobId)}`), {}, opts);
}

// ============================================================
// 汇总对象（方便 `api.xxx()` 调用与 mock 替换）
// ============================================================

export const api = {
  API_BASE,
  apiUrl,
  health,
  getSettings,
  patchSettings,
  setAiKey,
  clearAiKey,
  speakingSets,
  speakingSet,
  startSpeaking,
  getSpeakingSession,
  postSpeakingTurn,
  assessSpeaking,
  assessSpeakingAsync,
  followups,
  postStt,
  sparringTopics,
  sparringTopic,
  startSparring,
  getSparringSession,
  postSparringTurn,
  assessSparring,
  assessSparringAsync,
  listeningSets,
  listeningSet,
  listeningAudioUrl,
  fetchListeningAudio,
  postListeningAttempt,
  readingSets,
  readingSet,
  postReadingAttempt,
  writingTasks,
  postWritingAttempt,
  postWritingAttemptAsync,
  gradingJob,
  gradingJobs,
  writingAttempt,
  attempts,
  attempt,
  deleteAttempt,
  trashAttempts,
  restoreAttempt,
  purgeAttempt,
  backups,
  createBackup,
  restoreBackup,
  diagnosticsSummary,
  diagnosticsEvents,
  diagnosticsExportUrl,
  dataExportUrl,
  importPortableData,
  examSets,
  createExamSession,
  examSession,
  postExamResult,
  finishExam,
  examSessions,
  generateContent,
  contentJob,
  progressSummary,
  progressTrend,
  progressAnalytics,
  planToday,
  markPlanDone,
  reviewErrors,
  resolveReview,
  deleteReview,
  wordInfo,
  addVocab,
  vocabList,
  removeVocab,
  vocabExportUrl,
  vocabDue,
  reviewVocab,
  ttsUrl,
  fetchTtsAudio,
  speakingAudioUrl,
  putDraft,
  getDraft,
  deleteDraft,
} as const;

export default api;
