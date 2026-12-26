import {
  AlertItem,
  AnalyticsSummary,
  Batch,
  CropCycle,
  CropProfile,
  DailyTask,
  DiseaseRiskForecast,
  FertilizerRecipe,
  FieldParcel,
  HarvestLog,
  LeafScan,
  ScanMode,
  SeasonStageTemplate,
  SoilPrepLog,
  StickyTrapLog,
} from "../types";
import cropsData from "../data/crops.json";
import seasonTemplatesData from "../data/seasonTemplates.json";
import fertilizerVideosData from "../data/fertilizerVideos.json";
import { analyzeImageOfflineLocally, answerPlantQuestionOffline, enrichScanWithSolutions } from "./solutions";
import {
  cacheGet,
  cacheSet,
  clearQueuedMutations,
  enqueueMutation,
  getPendingLeafScans,
  getQueuedMutations,
  removePendingLeafScan,
  savePendingLeafScan,
} from "./offlineDb";

const ENV_API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_BASE = ENV_API_URL;
export const USER_GEMINI_KEY_STORAGE = "user_gemini_api_key";
const LEGACY_GEMINI_KEY_STORAGE = "agriseason_gemini_key";
const DIRECT_GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"];

export function getStoredGeminiKey(): string {
  const primary = (localStorage.getItem(USER_GEMINI_KEY_STORAGE) || "").trim();
  if (primary) return primary;
  const legacy = (localStorage.getItem(LEGACY_GEMINI_KEY_STORAGE) || "").trim();
  if (legacy) {
    localStorage.setItem(USER_GEMINI_KEY_STORAGE, legacy);
    localStorage.removeItem(LEGACY_GEMINI_KEY_STORAGE);
    return legacy;
  }
  return "";
}

function isStaticHostingWithoutBackend(): boolean {
  if (ENV_API_URL) return false;
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  return Boolean(host && host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]");
}

export async function checkBackendHealth(): Promise<{
  connected: boolean;
  url: string;
  error?: string;
  geminiConfigured?: boolean;
  geminiModel?: string;
}> {
  const url = `${window.location.origin}${API_BASE}/api/health`;
  const hasLocalKey = Boolean(getStoredGeminiKey());
  if (!navigator.onLine) {
    console.warn(`[API Health] Browser offline; skipping fetch to ${url}`);
    return { connected: false, url, error: "Browser is offline (navigator.onLine=false)", geminiConfigured: hasLocalKey };
  }
  if (isStaticHostingWithoutBackend()) {
    return {
      connected: false,
      url,
      error: "Static frontend mode (VITE_API_URL unset) — using direct browser Gemini API",
      geminiConfigured: hasLocalKey,
      geminiModel: DIRECT_GEMINI_MODELS[0],
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) {
      const msg = `HTTP ${res.status} ${res.statusText}`;
      console.error(`[API Health] Failed ${url}: ${msg}`);
      return { connected: false, url, error: msg, geminiConfigured: hasLocalKey };
    }
    const data = await res.json().catch(() => ({}));
    return {
      connected: true,
      url,
      geminiConfigured: Boolean(data.gemini_configured) || hasLocalKey,
      geminiModel: data.gemini_model || DIRECT_GEMINI_MODELS[0],
    };
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[API Health] Connection error for ${url}:`, msg);
    return { connected: false, url, error: msg, geminiConfigured: hasLocalKey };
  }
}

export async function saveGeminiApiKey(apiKey: string): Promise<{ geminiConfigured: boolean }> {
  const trimmed = apiKey.trim();
  localStorage.removeItem(LEGACY_GEMINI_KEY_STORAGE);
  if (trimmed) {
    localStorage.setItem(USER_GEMINI_KEY_STORAGE, trimmed);
  } else {
    localStorage.removeItem(USER_GEMINI_KEY_STORAGE);
  }
  return { geminiConfigured: Boolean(trimmed) };
}

async function fetchWithCache<T>(url: string, cacheKey: string, fallback: T): Promise<T> {
  const fullUrl = `${window.location.origin}${API_BASE}${url}`;
  try {
    const res = await fetch(`${API_BASE}${url}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const data = (await res.json()) as T;
    await cacheSet(cacheKey, data);
    return data;
  } catch (err) {
    console.error(`[API Fetch] Falling back to cache for ${fullUrl}:`, err);
    const cached = await cacheGet<T>(cacheKey);
    return cached ?? fallback;
  }
}

export async function fetchTasks(): Promise<DailyTask[]> {
  return fetchWithCache<DailyTask[]>("/api/tasks", "tasks", []);
}

export async function fetchAlerts(): Promise<AlertItem[]> {
  return fetchWithCache<AlertItem[]>("/api/alerts", "alerts", []);
}

export async function fetchForecasts(): Promise<DiseaseRiskForecast[]> {
  return fetchWithCache<DiseaseRiskForecast[]>("/api/forecasts", "forecasts", []);
}

export async function fetchCrops(): Promise<CropProfile[]> {
  const bundled = cropsData as CropProfile[];
  const list = await fetchWithCache<CropProfile[]>("/api/crops", "crops", bundled);
  return list && list.length > 0 ? list : bundled;
}

export async function fetchSeasonTemplates(): Promise<{ stages: SeasonStageTemplate[] }> {
  const bundled = seasonTemplatesData as { stages: SeasonStageTemplate[] };
  return fetchWithCache<{ stages: SeasonStageTemplate[] }>("/api/season-templates", "season_templates", bundled);
}

export async function fetchCropCycles(): Promise<CropCycle[]> {
  return fetchWithCache<CropCycle[]>("/api/crop-cycles", "crop_cycles", []);
}

export async function createCropCycle(payload: {
  crop_slug: string;
  variety_name: string;
  parcel_id?: number | null;
  new_parcel_name?: string;
  area_guntas: number;
  sowing_date: string;
  soil_type: string;
  irrigation_source: string;
  raised_bed_height_cm: number;
  manure_type: string;
  notes: string;
}): Promise<CropCycle> {
  const res = await fetch(`${API_BASE}/api/crop-cycles`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} creating crop cycle`);
  return res.json();
}

export async function fetchSoilPrepLogs(): Promise<SoilPrepLog[]> {
  return fetchWithCache<SoilPrepLog[]>("/api/soil-prep", "soil_prep", []);
}

export async function createSoilPrepLog(payload: Omit<SoilPrepLog, "id" | "created_at">): Promise<SoilPrepLog> {
  const res = await fetch(`${API_BASE}/api/soil-prep`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} saving soil prep log`);
  return res.json();
}

export async function fetchRecipes(): Promise<FertilizerRecipe[]> {
  const bundled = fertilizerVideosData as FertilizerRecipe[];
  const list = await fetchWithCache<FertilizerRecipe[]>("/api/recipes", "recipes", bundled);
  const source = list && list.length > 0 ? list : bundled;
  // Ensure every recipe has a valid YouTube video ID and beneficial_crops from bundled dataset
  const bySlug = new Map(bundled.map((b) => [b.slug, b]));
  return source.map((r) => {
    const b = bySlug.get(r.slug);
    return {
      ...r,
      youtube_video_id: r.youtube_video_id || b?.youtube_video_id || "",
      youtube_title: r.youtube_title || b?.youtube_title || r.name,
      youtube_title_te: r.youtube_title_te || b?.youtube_title_te || r.name_te,
      beneficial_crops:
        r.beneficial_crops && r.beneficial_crops.length > 0 ? r.beneficial_crops : b?.beneficial_crops || [],
    };
  });
}

export async function fetchBatches(): Promise<Batch[]> {
  return fetchWithCache<Batch[]>("/api/batches", "batches", []);
}

export async function fetchParcels(): Promise<FieldParcel[]> {
  return fetchWithCache<FieldParcel[]>("/api/parcels", "parcels", []);
}

export async function fetchScans(): Promise<LeafScan[]> {
  const scans = await fetchWithCache<LeafScan[]>("/api/scans", "scans", []);
  return scans.map(enrichScanWithSolutions);
}

export async function fetchStickyTraps(): Promise<StickyTrapLog[]> {
  return fetchWithCache<StickyTrapLog[]>("/api/sticky-traps", "traps", []);
}

export async function fetchHarvests(): Promise<HarvestLog[]> {
  return fetchWithCache<HarvestLog[]>("/api/harvests", "harvests", []);
}

export async function fetchAnalytics(): Promise<AnalyticsSummary | null> {
  return fetchWithCache<AnalyticsSummary | null>("/api/analytics/summary", "analytics", null);
}

export async function toggleTaskOnlineOrOffline(
  task: DailyTask,
  completed: boolean,
  voiceNote?: string
): Promise<{ offline: boolean }> {
  const payload: Record<string, unknown> = { completed };
  if (voiceNote !== undefined) payload.voice_note = voiceNote;

  // Optimistically update cache
  const cached = (await cacheGet<DailyTask[]>("tasks")) || [];
  const next = cached.map((t) =>
    t.id === task.id ? { ...t, completed, voice_note: voiceNote ?? t.voice_note } : t
  );
  await cacheSet("tasks", next);

  if (navigator.onLine && task.id > 0) {
    try {
      const res = await fetch(`${API_BASE}/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) return { offline: false };
    } catch {
      // fall through to offline queue
    }
  }

  await enqueueMutation({
    kind: "task_update",
    payload: { id: task.id > 0 ? task.id : undefined, client_id: task.client_id, ...payload },
  });
  return { offline: true };
}

export async function createTaskOnlineOrOffline(
  newTask: Omit<DailyTask, "id" | "completed_at">
): Promise<{ task: DailyTask; offline: boolean }> {
  const clientId = newTask.client_id || `cli-task-${Date.now()}`;
  const fullPayload = { ...newTask, client_id: clientId };

  if (navigator.onLine) {
    try {
      const res = await fetch(`${API_BASE}/api/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fullPayload),
      });
      if (res.ok) {
        const saved = (await res.json()) as DailyTask;
        return { task: saved, offline: false };
      }
    } catch {
      // queue offline
    }
  }

  const localTask: DailyTask = {
    ...fullPayload,
    id: -Date.now(),
    completed_at: null,
  };
  const cached = (await cacheGet<DailyTask[]>("tasks")) || [];
  await cacheSet("tasks", [localTask, ...cached]);
  await enqueueMutation({ kind: "new_task", payload: fullPayload });
  return { task: localTask, offline: true };
}

export async function ackAlert(alertId: number): Promise<void> {
  const cached = (await cacheGet<AlertItem[]>("alerts")) || [];
  await cacheSet(
    "alerts",
    cached.filter((a) => a.id !== alertId)
  );
  if (navigator.onLine) {
    await fetch(`${API_BASE}/api/alerts/${alertId}/ack`, { method: "POST" }).catch(() => {});
  }
}

export async function generateTodayTasks(): Promise<void> {
  await fetch(`${API_BASE}/api/tasks/generate`, { method: "POST" });
}

export async function refreshOutbreakForecast(params: {
  latitude: number;
  longitude: number;
  location_name: string;
  crop_age_days: number;
}): Promise<DiseaseRiskForecast[]> {
  const res = await fetch(`${API_BASE}/api/predict/outbreak-risk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, auto_create_tasks: true }),
  });
  if (!res.ok) throw new Error("Forecast refresh failed");
  const data = (await res.json()) as DiseaseRiskForecast[];
  await cacheSet("forecasts", data);
  return data;
}

export async function saveStickyTrapOnlineOrOffline(
  payload: Omit<StickyTrapLog, "id">
): Promise<{ offline: boolean }> {
  const clientId = payload.client_id || `cli-trap-${Date.now()}`;
  const body = { ...payload, client_id: clientId };

  if (navigator.onLine) {
    try {
      const res = await fetch(`${API_BASE}/api/sticky-traps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return { offline: false };
    } catch {
      // queue offline
    }
  }
  await enqueueMutation({ kind: "new_trap", payload: body });
  return { offline: true };
}

export async function saveHarvestOnlineOrOffline(
  payload: Omit<HarvestLog, "id" | "revenue_inr">
): Promise<{ offline: boolean }> {
  const clientId = payload.client_id || `cli-harv-${Date.now()}`;
  const body = { ...payload, client_id: clientId };

  if (navigator.onLine) {
    try {
      const res = await fetch(`${API_BASE}/api/harvests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return { offline: false };
    } catch {
      // queue offline
    }
  }
  await enqueueMutation({ kind: "new_harvest", payload: body });
  return { offline: true };
}

export async function createBatch(payload: Record<string, unknown>): Promise<Batch> {
  const res = await fetch(`${API_BASE}/api/batches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to create batch");
  return res.json();
}

function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)?.[1] || "image/jpeg";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function compressImageBeforeUpload(
  file: File,
  maxDim = 768,
  quality = 0.82
): Promise<File> {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        URL.revokeObjectURL(url);
        resolve(el);
      };
      el.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      el.src = url;
    });

    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || maxDim, img.naturalHeight || maxDim));
    const targetW = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (!blob) return file;
    const jpgName = (file.name || "capture").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], jpgName, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

async function parseBackendErrorMessage(res: Response): Promise<string> {
  const errBody = await res.text().catch(() => "");
  if (errBody.trim()) {
    try {
      const parsed = JSON.parse(errBody) as { error?: string; detail?: string; type?: string; message?: string };
      const msg = parsed.error || parsed.detail || parsed.message;
      if (msg) {
        if (parsed.type && !msg.startsWith(`${parsed.type}:`)) {
          return `${parsed.type}: ${msg}`;
        }
        return msg;
      }
    } catch {
      // Non-JSON response body (e.g. proxy 500 HTML/text)
    }
    return `HTTP ${res.status} ${res.statusText} — ${errBody.slice(0, 220)}`.trim();
  }
  if (res.status === 500) {
    return "Internal Server Error (empty response — ensure FastAPI backend is running on port 8000 and check terminal logs)";
  }
  return `HTTP ${res.status} ${res.statusText}`.trim();
}

async function callGeminiDirectFromBrowser(opts: {
  apiKey: string;
  question?: string;
  imageDataUrl?: string;
  cropSlug?: string;
  dasStage?: string;
  scanMode?: ScanMode;
  lang?: string;
  weatherSummary?: string;
  batchId?: number | null;
  parcelId?: number | null;
}): Promise<LeafScan> {
  const langCode = (opts.lang || "en").toLowerCase().startsWith("te") ? "te" : "en";
  const systemInstruction =
    "Concise agronomy vision API. Return ONLY valid minified JSON with exact keys " +
    "p (identified plant name), v ('field' or 'tray'), d (disease/pest/issue or 'Healthy'), " +
    "c (brief cause <=15 words), org (organic treatment name), prep (array of <=3 short steps), " +
    "chem (active chemical + brand example), dose (exact rate per L water & method), " +
    "risk (array of nearby susceptible crops). " +
    "1. AUTO-IDENTIFY the plant species. 2. Detect view 'field' or 'tray'. " +
    "3. Keep every value short and telegraphic. " +
    "If healthy, set c='none', org='none', prep=[], chem='none', dose='none', risk=[]. " +
    `Language: ${langCode === "te" ? "Telugu" : "English"}.`;

  const parts: Array<Record<string, unknown>> = [];
  if (opts.question?.trim()) {
    const ctx = [`lang=${langCode}`];
    if (opts.dasStage) ctx.push(`stage=${opts.dasStage}`);
    if (opts.weatherSummary) ctx.push(`weather=${opts.weatherSummary}`);
    parts.push({ text: `${ctx.join(";")} | Q: ${opts.question.trim()}` });
  } else {
    const dasMatch = (opts.dasStage || "").match(/-?\d+/);
    const dasVal = dasMatch ? dasMatch[0] : "21";
    let promptText = `das=${dasVal};lang=${langCode}`;
    if (opts.scanMode === "tray") promptText += ";view=tray";
    else if (opts.scanMode === "leaf") promptText += ";view=field";
    parts.push({ text: promptText });
  }

  if (opts.imageDataUrl) {
    const cleanedB64 = opts.imageDataUrl.includes(",")
      ? opts.imageDataUrl.split(",", 2)[1].trim()
      : opts.imageDataUrl.trim();
    if (cleanedB64) {
      parts.push({
        inlineData: {
          mimeType: "image/jpeg",
          data: cleanedB64,
        },
      });
    }
  }

  const basePayload = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ parts }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 768,
      responseMimeType: "application/json",
    },
  };

  let respJson: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null = null;
  let lastErr = "Gemini API request failed";
  for (const mdl of DIRECT_GEMINI_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": opts.apiKey,
      },
      body: JSON.stringify(basePayload),
    });
    if (res.status === 404) {
      lastErr = `Model ${mdl} returned 404`;
      continue;
    }
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Gemini API HTTP ${res.status}: ${errTxt.slice(0, 220)}`);
    }
    respJson = await res.json();
    break;
  }

  if (!respJson) throw new Error(lastErr);
  const rawText = (respJson.candidates?.[0]?.content?.parts || [])
    .map((pt) => pt.text || "")
    .join("")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(rawText) as {
    p?: string;
    v?: string;
    d?: string;
    c?: string;
    org?: string;
    prep?: string[];
    chem?: string;
    dose?: string;
    risk?: string[];
  };

  const detectedPlant = (parsed.p || "Field Crop").trim();
  const isTray = (parsed.v || "").toLowerCase() === "tray" || opts.scanMode === "tray";
  const issue = (parsed.d || "Healthy").trim();
  const healthy = ["healthy", "healthy leaf", "healthy plant", "ఆరోగ్య", "ఆరోగ్యకరమైన ఆకు"].includes(
    issue.toLowerCase()
  );
  const prepSteps = Array.isArray(parsed.prep) ? parsed.prep.filter(Boolean) : [];
  const orgName = (parsed.org || "none").trim();
  const organicList = healthy
    ? ["Healthy crop — continue routine morning watering and trap monitoring."]
    : prepSteps.length > 0
    ? prepSteps.map((s, idx) => (idx === 0 && orgName.toLowerCase() !== "none" ? `${orgName}: ${s}` : s))
    : orgName.toLowerCase() !== "none"
    ? [orgName]
    : ["Apply Neem Oil 1500 ppm (3 ml/L) and monitor."];

  const chemName = (parsed.chem || "none").trim();
  const doseRate = (parsed.dose || "none").trim();
  const chemicalList = healthy
    ? ["No chemical treatment needed."]
    : chemName.toLowerCase() !== "none" && doseRate.toLowerCase() !== "none"
    ? [`${chemName} — ${doseRate}`]
    : chemName.toLowerCase() !== "none"
    ? [chemName]
    : ["No chemical rescue needed unless symptoms spread."];

  const severity = healthy ? "None" : "High";
  return enrichScanWithSolutions({
    id: -Date.now(),
    batch_id: opts.batchId ?? null,
    parcel_id: opts.parcelId ?? null,
    crop_slug: opts.cropSlug || "green-chilli",
    detected_plant: detectedPlant,
    filename: opts.question ? "ai_question" : "direct_gemini_capture.jpg",
    scan_mode: isTray ? "tray" : "leaf",
    scan_type: isTray ? "whole_tray_or_bed" : "single_leaf",
    health_status: healthy ? "Healthy" : "Attention Needed",
    predicted_class: issue,
    predicted_class_te: langCode === "te" ? issue : "",
    meaning: healthy ? "No disease, pest, or stress lesions detected." : parsed.c || issue,
    meaning_te: langCode === "te" ? parsed.c || issue : "",
    confidence: healthy ? 95 : 93,
    severity,
    class_probabilities: { [issue]: healthy ? 95 : 93 },
    tray_metrics: null,
    organic_treatment: organicList,
    organic_treatment_te: langCode === "te" ? organicList : [],
    chemical_treatment: chemicalList,
    chemical_treatment_te: langCode === "te" ? chemicalList : [],
    nearby_risk_crops: Array.isArray(parsed.risk) ? parsed.risk : [],
    dose_rate: doseRate.toLowerCase() === "none" ? "" : doseRate,
    next_task: `${detectedPlant} (${issue}): ${organicList[0] || issue}`.slice(0, 140),
    next_task_te: langCode === "te" ? `${detectedPlant}: ${organicList[0] || issue}`.slice(0, 140) : "",
    ai_provider: "gemini-vision",
    gradcam_overlay_b64: opts.imageDataUrl || "",
    original_thumb_b64: opts.imageDataUrl || "",
    notes: opts.question || "",
    task_added: false,
    created_at: new Date().toISOString(),
  });
}

export async function predictLeafOrQueue(
  file: File,
  opts: {
    scan_mode?: ScanMode;
    crop_slug?: string;
    das_stage?: string;
    lang?: string;
    batch_id?: number | null;
    parcel_id?: number | null;
    notes?: string;
  }
): Promise<{
  scan: LeafScan;
  queuedOffline: boolean;
  networkOffline: boolean;
  missingKey?: boolean;
  errorReason?: string;
  serverError?: string;
}> {
  const uploadFile = await compressImageBeforeUpload(file, 768, 0.82);
  const clientId = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const scanMode: ScanMode = opts.scan_mode || "auto";
  const cropSlug = opts.crop_slug || "green-chilli";
  const userKey = getStoredGeminiKey();
  const endpoint = `${API_BASE}/api/predict/leaf`;
  const fullUrl = `${window.location.origin}${endpoint}`;
  let errorReason: string | undefined;
  let serverError: string | undefined;
  let missingKey = false;
  let networkOffline = !navigator.onLine;
  const dataUrl = await fileToDataUrl(uploadFile);

  if (!userKey) {
    missingKey = true;
    errorReason = "Please enter your free Gemini API key in Settings to use live AI scanning.";
  } else if (navigator.onLine) {
    let backendUnavailable = isStaticHostingWithoutBackend();
    if (!backendUnavailable) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const form = new FormData();
        form.append("file", uploadFile);
        form.append("scan_mode", scanMode);
        form.append("crop_slug", cropSlug);
        if (opts.das_stage) form.append("das_stage", opts.das_stage);
        if (opts.lang) form.append("lang", opts.lang);
        form.append("client_id", clientId);
        if (opts.batch_id) form.append("batch_id", String(opts.batch_id));
        if (opts.parcel_id) form.append("parcel_id", String(opts.parcel_id));
        if (opts.notes) form.append("notes", opts.notes);

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "X-Gemini-Api-Key": userKey },
          body: form,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const rawScan = (await res.json()) as LeafScan;
          return {
            scan: enrichScanWithSolutions(rawScan),
            queuedOffline: false,
            networkOffline: false,
            errorReason: rawScan.ai_error || undefined,
          };
        }
        const parsedErr = await parseBackendErrorMessage(res);
        if (res.status === 401) {
          missingKey = true;
          serverError = parsedErr;
          errorReason = parsedErr;
        } else if (res.status === 404 || res.status >= 502 || parsedErr.includes("empty response")) {
          backendUnavailable = true;
        } else {
          networkOffline = false;
          serverError = `HTTP ${res.status}: ${parsedErr}`;
          errorReason = serverError;
          console.error(`[Leaf/Tray Scan] Server error from ${fullUrl}: ${serverError}`);
        }
      } catch (err) {
        clearTimeout(timer);
        backendUnavailable = true;
        errorReason = err instanceof Error ? err.message : String(err);
      }
    }

    if (backendUnavailable && !missingKey) {
      try {
        const directScan = await callGeminiDirectFromBrowser({
          apiKey: userKey,
          imageDataUrl: dataUrl,
          cropSlug,
          dasStage: opts.das_stage,
          scanMode,
          lang: opts.lang,
          batchId: opts.batch_id,
          parcelId: opts.parcel_id,
        });
        return {
          scan: directScan,
          queuedOffline: false,
          networkOffline: false,
        };
      } catch (directErr) {
        serverError = directErr instanceof Error ? directErr.message : String(directErr);
        errorReason = serverError;
        networkOffline = false;
        console.error("[Leaf/Tray Scan] Direct Gemini fallback failed:", serverError);
      }
    }
  } else {
    networkOffline = true;
    errorReason = "Device is offline (navigator.onLine=false)";
    console.warn(`[Leaf/Tray Scan] ${errorReason}; using local offline analyzer & IndexedDB queue.`);
  }

  // Queue compressed photo in IndexedDB when network is down AND compute instant local diagnosis/tray report
  if (networkOffline) {
    await savePendingLeafScan({
      client_id: clientId,
      filename: uploadFile.name || "leaf_capture.jpg",
      dataUrl,
      batch_id: opts.batch_id ?? null,
      parcel_id: opts.parcel_id ?? null,
      notes: opts.notes || "",
      created_at: new Date().toISOString(),
    });
  }

  const localScan = await analyzeImageOfflineLocally(uploadFile, scanMode, {
    crop_slug: cropSlug,
    batch_id: opts.batch_id,
    parcel_id: opts.parcel_id,
    notes: opts.notes,
    client_id: clientId,
  });

  return {
    scan: enrichScanWithSolutions(localScan),
    queuedOffline: networkOffline,
    networkOffline,
    missingKey,
    errorReason,
    serverError,
  };
}

export async function askPlantOnlineOrOffline(payload: {
  question: string;
  crop_slug?: string;
  das_stage?: string;
  lang?: string;
  weather_summary?: string;
  batch_id?: number | null;
  parcel_id?: number | null;
}): Promise<{
  scan: LeafScan;
  offline: boolean;
  networkOffline: boolean;
  missingKey?: boolean;
  errorReason?: string;
  serverError?: string;
}> {
  const endpoint = `${API_BASE}/api/ask-ai`;
  const userKey = getStoredGeminiKey();
  let errorReason: string | undefined;
  let serverError: string | undefined;
  let missingKey = false;
  let networkOffline = !navigator.onLine;

  if (!userKey) {
    missingKey = true;
    errorReason = "Please enter your free Gemini API key in Settings to use live AI scanning.";
  } else if (navigator.onLine) {
    let backendUnavailable = isStaticHostingWithoutBackend();
    if (!backendUnavailable) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Gemini-Api-Key": userKey,
          },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const rawScan = (await res.json()) as LeafScan;
          return {
            scan: enrichScanWithSolutions(rawScan),
            offline: false,
            networkOffline: false,
            errorReason: rawScan.ai_error || undefined,
          };
        }
        const parsedErr = await parseBackendErrorMessage(res);
        if (res.status === 401) {
          missingKey = true;
          serverError = parsedErr;
          errorReason = parsedErr;
        } else if (res.status === 404 || res.status >= 502 || parsedErr.includes("empty response")) {
          backendUnavailable = true;
        } else {
          networkOffline = false;
          serverError = `HTTP ${res.status}: ${parsedErr}`;
          errorReason = serverError;
          console.error(`[Ask AI] Server error from ${endpoint}: ${serverError}`);
        }
      } catch (err) {
        clearTimeout(timer);
        backendUnavailable = true;
        errorReason = err instanceof Error ? err.message : String(err);
      }
    }

    if (backendUnavailable && !missingKey) {
      try {
        const directScan = await callGeminiDirectFromBrowser({
          apiKey: userKey,
          question: payload.question,
          cropSlug: payload.crop_slug,
          dasStage: payload.das_stage,
          lang: payload.lang,
          weatherSummary: payload.weather_summary,
          batchId: payload.batch_id,
          parcelId: payload.parcel_id,
        });
        return {
          scan: directScan,
          offline: false,
          networkOffline: false,
        };
      } catch (directErr) {
        serverError = directErr instanceof Error ? directErr.message : String(directErr);
        errorReason = serverError;
        networkOffline = false;
        console.error("[Ask AI] Direct Gemini fallback failed:", serverError);
      }
    }
  } else {
    networkOffline = true;
    errorReason = "Device is offline (navigator.onLine=false)";
  }

  const offlineAns = answerPlantQuestionOffline(payload.question, {
    crop_slug: payload.crop_slug,
    weather_summary: payload.weather_summary,
    batch_id: payload.batch_id,
    parcel_id: payload.parcel_id,
    lang: payload.lang,
  });
  return {
    scan: offlineAns,
    offline: networkOffline,
    networkOffline,
    missingKey,
    errorReason,
    serverError,
  };
}

export async function addTreatmentTaskFromScan(
  scan: LeafScan,
  mode: "organic" | "chemical" | "next_task"
): Promise<DailyTask> {
  if (navigator.onLine && scan.id > 0) {
    try {
      const res = await fetch(`${API_BASE}/api/scans/${scan.id}/add-task?mode=${mode}`, {
        method: "POST",
      });
      if (res.ok) return res.json();
      console.error(`[Add Treatment Task] Server error ${res.status} for /api/scans/${scan.id}/add-task`);
    } catch (err) {
      console.error("[Add Treatment Task] Falling back to offline task queue:", err);
    }
  }

  const steps = mode === "chemical" ? scan.chemical_treatment : scan.organic_treatment;
  const stepsTe = mode === "chemical" ? scan.chemical_treatment_te : scan.organic_treatment_te;
  const titleEn =
    mode === "next_task" && scan.next_task
      ? scan.next_task
      : `${mode === "chemical" ? "Chemical Rescue" : "Organic Treatment"}: ${scan.predicted_class}`;
  const titleTe =
    mode === "next_task" && scan.next_task_te
      ? scan.next_task_te
      : `${mode === "chemical" ? "రసాయన నివారణ" : "సేంద్రియ చికిత్స"}: ${scan.predicted_class_te || scan.predicted_class}`;

  const { task } = await createTaskOnlineOrOffline({
    client_id: `scan-task-${scan.client_id || scan.id}-${mode}`,
    title: titleEn,
    title_te: titleTe,
    description: steps.join(" "),
    description_te: stepsTe.join(" "),
    task_date: new Date().toISOString().slice(0, 10),
    shift: "evening",
    category: "treatment",
    priority: scan.severity === "High" || scan.severity === "Critical" ? "high" : "normal",
    crop_slug: scan.crop_slug || "green-chilli",
    lead_time_hours: 0,
    source: "diagnosis",
    batch_id: scan.batch_id,
    parcel_id: scan.parcel_id,
    recipe_id: null,
    completed: false,
    voice_note: "",
  });
  return task;
}

export async function syncPendingOfflineData(): Promise<{
  syncedMutations: number;
  syncedScans: number;
}> {
  if (!navigator.onLine) return { syncedMutations: 0, syncedScans: 0 };

  const queue = await getQueuedMutations();
  let syncedMutations = 0;

  if (queue.length > 0) {
    const payload = {
      task_updates: queue.filter((q) => q.kind === "task_update").map((q) => q.payload),
      new_tasks: queue.filter((q) => q.kind === "new_task").map((q) => q.payload),
      new_traps: queue.filter((q) => q.kind === "new_trap").map((q) => q.payload),
      new_harvests: queue.filter((q) => q.kind === "new_harvest").map((q) => q.payload),
    };
    const res = await fetch(`${API_BASE}/api/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await clearQueuedMutations(queue.map((q) => q.id));
      syncedMutations = queue.length;
    }
  }

  const pendingScans = await getPendingLeafScans();
  let syncedScans = 0;
  for (const ps of pendingScans) {
    try {
      const form = new FormData();
      form.append("file", dataUrlToBlob(ps.dataUrl), ps.filename);
      form.append("client_id", ps.client_id);
      if (ps.batch_id) form.append("batch_id", String(ps.batch_id));
      if (ps.parcel_id) form.append("parcel_id", String(ps.parcel_id));
      if (ps.notes) form.append("notes", ps.notes);
      const res = await fetch(`${API_BASE}/api/predict/leaf`, { method: "POST", body: form });
      if (res.ok) {
        await removePendingLeafScan(ps.client_id);
        syncedScans += 1;
      }
    } catch {
      // keep in queue
    }
  }

  return { syncedMutations, syncedScans };
}

export async function getPendingSyncCount(): Promise<number> {
  const [q, s] = await Promise.all([getQueuedMutations(), getPendingLeafScans()]);
  return q.length + s.length;
}
