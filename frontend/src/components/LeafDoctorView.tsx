import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Droplets,
  Eye,
  FlaskConical,
  Grid3X3,
  Info,
  Key,
  Leaf,
  Loader2,
  MessageSquareText,
  PlusCircle,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Sprout,
  Upload,
} from "lucide-react";
import { Batch, CropCycle, CropProfile, DiseaseRiskForecast, FieldParcel, Lang, LeafScan, PendingLeafScan, ScanMode } from "../types";
import { getStoredGeminiKey } from "../lib/api";
import { UI_TEXT, translateRiskLevel } from "../lib/i18n";

const QUICK_PLANT_PROMPTS: Array<{ en: string; te: string }> = [
  {
    en: "Why are my bitter gourd or chilli leaves curling?",
    te: "నా కాకర లేదా మిరప ఆకులు ఎందుకు ముడుచుకుంటున్నాయి?",
  },
  {
    en: "How to stop damping-off and root rot in nursery trays?",
    te: "నర్సరీ ట్రేలలో నారుకుళ్ళు మరియు వేరు కుళ్ళును ఎలా ఆపాలి?",
  },
  {
    en: "Best organic spray for whiteflies & thrips right now",
    te: "తెల్లదోమ & తామర పురుగులకు ఇప్పుడు ఉత్తమ సేంద్రియ పిచికారీ ఏది?",
  },
  {
    en: "How much Trichoderma viride or NPK 19:19:19 per litre?",
    te: "లీటర్ నీటికి ట్రైకోడెర్మా విరిడి లేదా NPK 19:19:19 ఎంత కలపాలి?",
  },
  {
    en: "Which crop is safe to grow near infected plants?",
    te: "వ్యాధి సోకిన మొక్కల పక్కన ఏ పంట వేసుకోవడం సురక్షితం?",
  },
  {
    en: "Step-by-step banana peel & chulha ash fertilizer mix",
    te: "అరటి తొక్కలు & పొయ్యి బూడిద ఎరువు దశలవారీగా ఎలా తయారు చేయాలి?",
  },
  {
    en: "Is today's weather risky for fungal blight or blast?",
    te: "నేటి వాతావరణం ఫంగస్ మచ్చ లేదా వరి అగ్గి తెగులుకు ప్రమాదకరమా?",
  },
];

interface LeafDoctorViewProps {
  lang: Lang;
  backendConnected: boolean;
  geminiConfigured: boolean;
  crops: CropProfile[];
  cropCycles?: CropCycle[];
  batches: Batch[];
  parcels: FieldParcel[];
  forecasts?: DiseaseRiskForecast[];
  scans: LeafScan[];
  pendingScans: PendingLeafScan[];
  onOpenApiKeyModal?: () => void;
  onSaveGeminiKey: (key: string) => Promise<void>;
  onPredictLeaf: (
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
  ) => Promise<{
    scan: LeafScan;
    queuedOffline: boolean;
    networkOffline?: boolean;
    missingKey?: boolean;
    errorReason?: string;
    serverError?: string;
  }>;
  onAskPlant?: (payload: {
    question: string;
    crop_slug?: string;
    das_stage?: string;
    lang?: string;
    weather_summary?: string;
    batch_id?: number | null;
    parcel_id?: number | null;
  }) => Promise<{
    scan: LeafScan;
    offline: boolean;
    networkOffline?: boolean;
    missingKey?: boolean;
    errorReason?: string;
    serverError?: string;
  }>;
  onAddTreatmentTask: (scan: LeafScan, mode: "organic" | "chemical" | "next_task") => Promise<void>;
}

const SAMPLE_PROFILES = [
  { key: "tray", cropSlug: "green-chilli", filename: "sample_nursery_tray_overview.png", labelEn: "Wide 104-Tray Overview", labelTe: "పూర్తి 104-ట్రే ఫోటో", bg: "#2e7d32", spot: "#1b5e20" },
  { key: "healthy", cropSlug: "green-chilli", filename: "sample_healthy_leaf.png", labelEn: "Healthy Leaf", labelTe: "ఆరోగ్య ఆకు", bg: "#2e7d32", spot: "#1b5e20" },
  { key: "clcv", cropSlug: "green-chilli", filename: "sample_clcv_curl.png", labelEn: "CLCV Curl Virus", labelTe: "ఆకు ముడత వైరస్", bg: "#9e9d24", spot: "#fdd835" },
  { key: "damping", cropSlug: "green-chilli", filename: "sample_damping_off.png", labelEn: "Damping-Off", labelTe: "నారుకుళ్ళు", bg: "#4e342e", spot: "#1c1917" },
  { key: "spot", cropSlug: "green-chilli", filename: "sample_cercospora_spot.png", labelEn: "Cercospora Spot", labelTe: "ఆకు మచ్చ", bg: "#388e3c", spot: "#5d4037" },
  { key: "thrips", cropSlug: "green-chilli", filename: "sample_thrips_curl.png", labelEn: "Thrips / Mite", labelTe: "తామర / నల్లి", bg: "#558b2f", spot: "#dce775" },
  { key: "nutrient", cropSlug: "green-chilli", filename: "sample_nutrient_deficiency.png", labelEn: "Nutrient Def.", labelTe: "పోషక లోపం", bg: "#c0ca33", spot: "#f9a825" },
  { key: "paddy_blast", cropSlug: "paddy", filename: "sample_paddy_blast.png", labelEn: "Paddy Blast", labelTe: "వరి అగ్గి తెగులు", bg: "#4d7c0f", spot: "#78350f" },
  { key: "paddy_bph", cropSlug: "paddy", filename: "sample_paddy_bph_borer.png", labelEn: "Paddy BPH / Borer", labelTe: "వరి సుడిదోమ / పురుగు", bg: "#65a30d", spot: "#ca8a04" },
  { key: "maize_faw", cropSlug: "corn", filename: "sample_maize_faw.png", labelEn: "Maize Fall Armyworm", labelTe: "మొక్కజొన్న కత్తెర పురుగు", bg: "#3f6212", spot: "#eab308" },
  { key: "maize_blight", cropSlug: "corn", filename: "sample_maize_turcicum_blight.png", labelEn: "Maize Leaf Blight", labelTe: "మొక్కజొన్న ఆకు ఎండు", bg: "#4d7c0f", spot: "#57534e" },
  { key: "maize_stalk", cropSlug: "corn", filename: "sample_maize_stalk_rot.png", labelEn: "Maize Stalk Rot", labelTe: "మొక్కజొన్న కాండం కుళ్ళు", bg: "#44403c", spot: "#1c1917" },
];

async function generateSampleImageFile(profile: (typeof SAMPLE_PROFILES)[number]): Promise<File> {
  const canvas = document.createElement("canvas");
  if (profile.key === "tray") {
    canvas.width = 390;
    canvas.height = 240;
    const ctx = canvas.getContext("2d")!;
    // Dark cocopeat pro-tray base
    ctx.fillStyle = "#231a16";
    ctx.fillRect(0, 0, 390, 240);
    // 13x8 = 104 cavities with ~76% green seedlings, empty gaps & wet spots
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 13; c++) {
        const x0 = c * 30 + 3;
        const y0 = r * 30 + 3;
        ctx.strokeStyle = "#3f332c";
        ctx.strokeRect(x0, y0, 24, 24);
        if ((r * 13 + c) % 4 === 0) {
          // Empty dark wet cocopeat cavity
          ctx.fillStyle = "#14100e";
          ctx.fillRect(x0 + 2, y0 + 2, 20, 20);
        } else {
          // Green chilli seedling
          ctx.fillStyle = "#2ea043";
          ctx.beginPath();
          ctx.arc(x0 + 12, y0 + 12, 9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Yellow sticky trap hung at top-right corner
    ctx.fillStyle = "#facc15";
    ctx.fillRect(328, 8, 52, 68);
  } else {
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#e7e5e4";
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = profile.bg;
    ctx.beginPath();
    ctx.moveTo(128, 22);
    ctx.bezierCurveTo(210, 75, 200, 190, 128, 232);
    ctx.bezierCurveTo(56, 190, 46, 75, 128, 22);
    ctx.fill();

    ctx.strokeStyle = "#d9f99d";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(128, 28);
    ctx.lineTo(128, 224);
    ctx.stroke();

    ctx.fillStyle = profile.spot;
    for (let i = 0; i < 16; i++) {
      const x = 80 + ((i * 37) % 95);
      const y = 60 + ((i * 53) % 130);
      ctx.beginPath();
      ctx.arc(x, y, profile.key === "healthy" ? 2 : 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      resolve(new File([blob!], profile.filename, { type: "image/png" }));
    }, "image/png");
  });
}

export const LeafDoctorView: React.FC<LeafDoctorViewProps> = ({
  lang,
  backendConnected,
  geminiConfigured,
  crops,
  cropCycles = [],
  batches,
  parcels,
  forecasts = [],
  scans,
  pendingScans,
  onOpenApiKeyModal,
  onSaveGeminiKey,
  onPredictLeaf,
  onAskPlant,
  onAddTreatmentTask,
}) => {
  const t = UI_TEXT[lang];
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanMode, setScanMode] = useState<ScanMode>("auto");
  const [selectedCropSlug, setSelectedCropSlug] = useState<string>("auto");
  const [selectedBatch, setSelectedBatch] = useState<string>(batches[0] ? String(batches[0].id) : "");
  const [selectedParcel, setSelectedParcel] = useState<string>("");
  const [dasStage, setDasStage] = useState<string>(() =>
    batches[0] ? `Day ${batches[0].days_since_sowing} (${batches[0].status})` : "Day 22 (Vegetative / Nursery)"
  );
  const [notes, setNotes] = useState("");
  const [customQuestion, setCustomQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeScan, setActiveScan] = useState<LeafScan | null>(scans[0] || null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [apiErrorMsg, setApiErrorMsg] = useState<string>("");
  const [showSettings, setShowSettings] = useState(false);
  const [geminiInput, setGeminiInput] = useState(() => getStoredGeminiKey());
  const [savingKey, setSavingKey] = useState(false);

  const openKeySettings = () => {
    if (onOpenApiKeyModal) {
      onOpenApiKeyModal();
    } else {
      setShowSettings((v) => !v);
    }
  };

  const handleCropSelectChange = (slug: string) => {
    setSelectedCropSlug(slug);
    const cy = cropCycles.find((c) => c.crop_slug === slug && c.status === "active");
    if (cy) {
      setDasStage(`Day ${cy.das} (Stage ${cy.current_stage})`);
    }
  };

  const handleFile = async (file: File, overrideMode?: ScanMode, overrideCropSlug?: string) => {
    const hasLocalKey = Boolean(getStoredGeminiKey());
    if (!hasLocalKey) {
      openKeySettings();
    }
    setLoading(true);
    setStatusMsg("");
    setApiErrorMsg("");
    try {
      const modeToUse = overrideMode || scanMode;
      const cropToUse = overrideCropSlug || selectedCropSlug;
      const res = await onPredictLeaf(file, {
        scan_mode: modeToUse,
        crop_slug: cropToUse,
        das_stage: dasStage,
        lang,
        batch_id: selectedBatch ? Number(selectedBatch) : null,
        parcel_id: selectedParcel ? Number(selectedParcel) : null,
        notes,
      });
      setActiveScan(res.scan);
      if (res.missingKey) {
        if (hasLocalKey) openKeySettings();
        setStatusMsg(
          lang === "te"
            ? "లైవ్ AI స్కాన్ కోసం సెట్టింగ్స్‌లో మీ ఉచిత Gemini API కీ నమోదు చేయండి — ప్రస్తుతానికి లోకల్ ఆఫ్‌లైన్ అగ్రోనమీ గైడ్ చూపబడింది."
            : "No Gemini API key saved — enter your free key in Settings for live AI. Showing local offline agronomy guide."
        );
      } else if (res.serverError) {
        setApiErrorMsg(
          lang === "te"
            ? `సర్వర్ లోపం (${res.serverError}) — లోకల్ అగ్రోనమీ గైడ్ ఫాల్‌బ్యాక్ చూపబడింది.`
            : `Backend error (${res.serverError}) — showing local agronomy solution card as fallback.`
        );
      } else if (res.scan.ai_error) {
        setApiErrorMsg(res.scan.ai_error);
      }
      if (res.networkOffline && res.queuedOffline && !res.missingKey) {
        setStatusMsg(
          lang === "te"
            ? `పరికరం ఆఫ్‌లైన్‌లో ఉంది — ఫోటో IndexedDB లో సేవ్ అయింది (${res.errorReason || "Offline"}).`
            : `Device offline — photo queued in IndexedDB for server sync (${res.errorReason || "Offline"}).`
        );
      } else if (res.queuedOffline && !res.serverError && !res.missingKey) {
        setStatusMsg(
          lang === "te"
            ? "లోకల్ అగ్రోనమీ విశ్లేషణ చూపబడింది."
            : "Local agronomy guide fallback shown."
        );
      }
    } catch (err) {
      setApiErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleAskQuestion = async (qText: string) => {
    const cleanQ = qText.trim();
    if (!cleanQ || !onAskPlant) return;
    const hasLocalKey = Boolean(getStoredGeminiKey());
    if (!hasLocalKey) {
      openKeySettings();
    }
    setLoading(true);
    setStatusMsg("");
    setApiErrorMsg("");
    try {
      const fc0 = forecasts[0];
      const weatherStr = fc0
        ? `${fc0.temp_max_c}C max, ${fc0.humidity_pct}% RH, ${fc0.rain_mm}mm rain (${fc0.location_name})`
        : "";
      const res = await onAskPlant({
        question: cleanQ,
        crop_slug: selectedCropSlug,
        das_stage: dasStage,
        lang,
        weather_summary: weatherStr,
        batch_id: selectedBatch ? Number(selectedBatch) : null,
        parcel_id: selectedParcel ? Number(selectedParcel) : null,
      });
      setActiveScan(res.scan);
      setCustomQuestion("");
      if (res.missingKey) {
        if (hasLocalKey) openKeySettings();
        setStatusMsg(
          lang === "te"
            ? "లైవ్ AI కోసం సెట్టింగ్స్‌లో మీ ఉచిత Gemini API కీ నమోదు చేయండి — స్థానిక అగ్రోనమీ గైడ్ చూపబడింది."
            : "No Gemini API key saved — enter your free key in Settings for live AI. Showing local offline agronomy guide."
        );
      } else if (res.serverError) {
        setApiErrorMsg(
          lang === "te"
            ? `సర్వర్ లోపం (${res.serverError}) — లోకల్ అగ్రోనమీ సమాధానం చూపబడింది.`
            : `Backend error (${res.serverError}) — showing local agronomy solution card as fallback.`
        );
      } else if (res.errorReason) {
        setApiErrorMsg(res.errorReason);
      }
      if ((res.networkOffline || res.offline) && !res.missingKey) {
        setStatusMsg(
          lang === "te"
            ? "ఆఫ్‌లైన్ స్థానిక వ్యవసాయ సలహా చూపబడింది (పరికరం ఆఫ్‌లైన్)."
            : "Offline local agronomy guide shown (device offline)."
        );
      }
    } catch (err) {
      setApiErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleAddTask = async (modeOverride: "organic" | "chemical" | "next_task" = "next_task") => {
    if (!activeScan) return;
    await onAddTreatmentTask(activeScan, modeOverride);
    setActiveScan({ ...activeScan, task_added: true });
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKey(true);
    try {
      await onSaveGeminiKey(geminiInput);
      setShowSettings(false);
    } finally {
      setSavingKey(false);
    }
  };

  const severityBadgeColor = (sev: string) => {
    if (sev === "Critical" || sev === "High") return "bg-red-100 text-red-900 border-red-300";
    if (sev === "Moderate") return "bg-amber-100 text-amber-900 border-amber-300";
    return "bg-green-100 text-green-900 border-green-300";
  };

  const isTray = activeScan?.scan_mode === "tray" && Boolean(activeScan?.tray_metrics);

  return (
    <div className="space-y-6">
      {/* Free Gemini Vision Key Banner & Inline Settings Drawer */}
      {!geminiConfigured && (
        <div
          data-testid="gemini-key-banner"
          className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <Key className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-black text-amber-950">
                {lang === "te"
                  ? "లైవ్ AI ఫోటో స్కానింగ్ కోసం సెట్టింగ్స్‌లో మీ ఉచిత GEMINI_API_KEY జోడించండి"
                  : "Add your free GEMINI_API_KEY in Settings to enable live AI photo scanning"}
              </p>
              <p className="text-xs font-semibold text-amber-900 mt-0.5">
                {lang === "te"
                  ? "కీ లేనప్పుడు లేదా ఇంటర్నెట్ లేనప్పుడు యాప్ సురక్షితంగా లోకల్ solutions.json & ఆఫ్‌లైన్ మోడల్స్ వాడుతుంది."
                  : "Without an API key or internet, AI Scan safely falls back to local solutions.json & offline vision models."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openKeySettings}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-black text-white shadow hover:bg-amber-700"
          >
            <Settings className="h-4 w-4" />
            {lang === "te" ? "సెట్టింగ్స్ / API కీ" : "Settings / API Key"}
          </button>
        </div>
      )}

      {showSettings && (
        <form
          onSubmit={handleSaveKey}
          className="rounded-2xl border-2 border-canopy/40 bg-white p-5 shadow-md space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Key className="h-5 w-5 text-canopy" />
              {lang === "te"
                ? "ఉచిత Google Gemini Vision API కీ సెటప్"
                : "Free Google Gemini Vision Setup (Google AI Studio)"}
            </h3>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            1. Get a 100% free key from{" "}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-canopy underline"
            >
              aistudio.google.com/apikey
            </a>
            . 2. Paste it below (or add <code className="bg-slate-100 px-1 rounded">GEMINI_API_KEY=...</code> in{" "}
            <code className="bg-slate-100 px-1 rounded">backend/.env</code>).
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={geminiInput}
              onChange={(e) => setGeminiInput(e.target.value)}
              placeholder="Paste free GEMINI_API_KEY (AIzaSy...)"
              className="flex-1 min-w-[220px] min-h-[44px] rounded-xl border-2 border-slate-300 px-3.5 text-sm font-mono"
            />
            <button
              type="submit"
              disabled={savingKey}
              className="min-h-[44px] rounded-xl bg-canopy px-5 text-sm font-extrabold text-white hover:bg-leaf disabled:opacity-60"
            >
              {savingKey ? "Saving..." : lang === "te" ? "కీ సేవ్ చేయి" : "Save Free API Key"}
            </button>
          </div>
        </form>
      )}

      {/* Upload / Camera Capture Box */}
      <div className="rounded-2xl border-2 border-green-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <Leaf className="h-6 w-6 text-canopy" />
              {t.leafDoctorTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{t.leafDoctorDesc}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-extrabold border ${
                geminiConfigured
                  ? "bg-green-50 text-green-900 border-green-300"
                  : "bg-amber-50 text-amber-900 border-amber-300"
              }`}
            >
              {geminiConfigured
                ? lang === "te"
                  ? "Live AI Ready (లైవ్ AI సిద్ధం)"
                  : "Live AI Ready"
                : lang === "te"
                ? "కీ లేదు — ఆఫ్‌లైన్ గైడ్ మోడ్"
                : "No Key — Offline Guide Mode"}
            </span>
            <button
              type="button"
              onClick={openKeySettings}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-slate-300 bg-slate-50 px-2.5 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
            >
              <Settings className="h-3.5 w-3.5" />
              {lang === "te" ? "API కీ" : "API Key"}
            </button>
          </div>
        </div>

        {/* Two-Mode Scanner Selector (+ Auto-Detect) */}
        <div className="space-y-1.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">{t.scanModeLabel}</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                { id: "auto", label: t.modeAuto, icon: <Sparkles className="h-4 w-4" /> },
                { id: "leaf", label: t.modeLeaf, icon: <Leaf className="h-4 w-4" /> },
                { id: "tray", label: t.modeTray, icon: <Grid3X3 className="h-4 w-4" /> },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setScanMode(m.id)}
                className={`min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border-2 px-3 text-xs sm:text-sm font-extrabold transition ${
                  scanMode === m.id
                    ? "border-canopy bg-sprout text-canopy shadow-sm"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {m.icon}
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={selectedCropSlug}
            onChange={(e) => handleCropSelectChange(e.target.value)}
            className="min-h-[44px] rounded-xl border-2 border-green-300 bg-green-50/40 px-3 text-sm font-extrabold text-canopy"
          >
            <option value="auto">
              {lang === "te"
                ? "ఫోటో నుండి పంటను ఆటో-గుర్తించు"
                : "Auto-Identify Plant from Photo"}
            </option>
            {crops.map((c) => (
              <option key={c.slug} value={c.slug}>
                {lang === "te" ? `${c.name_te} (${c.name})` : c.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={dasStage}
            onChange={(e) => setDasStage(e.target.value)}
            placeholder={lang === "te" ? "దశ / DAS (ఉదా: Day 22)" : "Stage / DAS (e.g. Day 22)"}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
          />

          <select
            value={selectedBatch}
            onChange={(e) => {
              setSelectedBatch(e.target.value);
              const b = batches.find((x) => String(x.id) === e.target.value);
              if (b) setDasStage(`Day ${b.days_since_sowing} (${b.status})`);
            }}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
          >
            <option value="">{lang === "te" ? "నర్సరీ బ్యాచ్ (ఐచ్ఛికం)" : "Nursery Batch (Optional)"}</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batch_code} — {b.variety_name}
              </option>
            ))}
          </select>

          <select
            value={selectedParcel}
            onChange={(e) => setSelectedParcel(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
          >
            <option value="">{lang === "te" ? "గుంట మడి (ఐచ్ఛికం)" : "Gunta Field Plot (Optional)"}</option>
            {parcels.map((p) => (
              <option key={p.id} value={p.id}>
                {p.parcel_name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={lang === "te" ? "లక్షణాల గమనిక..." : "Symptom note (e.g. tray #5 edge)"}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
          }}
        />

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-[52px] items-center gap-2.5 rounded-2xl bg-canopy px-6 text-base font-extrabold text-white shadow hover:bg-leaf disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
            {t.takePhoto}
          </button>

          <label className="inline-flex min-h-[52px] cursor-pointer items-center gap-2 rounded-2xl border-2 border-slate-300 bg-slate-50 px-5 text-sm font-bold text-slate-800 hover:bg-slate-100">
            <Upload className="h-5 w-5 text-canopy" />
            {lang === "te" ? "గ్యాలరీ నుండి ఎంచుకోండి" : "Browse Gallery"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
          </label>
        </div>

        {/* Ask AI Below the Scanner: Horizontally Scrollable Quick Plant Prompt Chips + Custom Input */}
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-canopy flex items-center gap-1.5">
              <MessageSquareText className="h-4 w-4" />
              {lang === "te"
                ? "ఫోటో లేకుండానే పంట ప్రశ్న అడగండి (క్విక్ ప్రాంప్ట్స్)"
                : "Ask AI About Your Plants (Quick Prompts)"}
            </span>
          </div>

          <div
            data-testid="quick-plant-prompts"
            className="flex gap-2 overflow-x-auto pb-2 no-scrollbar"
          >
            {QUICK_PLANT_PROMPTS.map((qp, idx) => {
              const label = lang === "te" ? qp.te : qp.en;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={loading}
                  onClick={() => handleAskQuestion(label)}
                  className="shrink-0 min-h-[40px] rounded-full border-2 border-emerald-300 bg-emerald-50/80 px-3.5 py-1.5 text-xs font-extrabold text-emerald-950 hover:bg-emerald-100 disabled:opacity-60 transition"
                >
                  {label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskQuestion(customQuestion);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder={
                lang === "te"
                  ? "మీ ప్రశ్న టైప్ చేయండి (ఉదా: Dekalb DKC 9217 మొక్కజొన్న సుడిలో రంధ్రాలు)"
                  : "Ask any plant question (e.g., My Dekalb DKC 9217 maize has holes in the central whorl)"
              }
              className="flex-1 min-w-[220px] min-h-[44px] rounded-xl border-2 border-slate-300 px-3.5 text-sm font-medium focus:border-canopy focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !customQuestion.trim()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-canopy px-5 text-sm font-extrabold text-white shadow hover:bg-leaf disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {lang === "te" ? "AI ని అడగండి" : "Ask AI"}
            </button>
          </form>
        </div>

        {/* One-tap synthetic samples (Wide Tray + Leaf Classes) */}
        <div className="pt-2 border-t border-slate-100">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-canopy" />
            {t.testSamples}
          </div>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROFILES.map((sp) => (
              <button
                key={sp.key}
                type="button"
                disabled={loading}
                onClick={async () => {
                  setSelectedCropSlug(sp.cropSlug);
                  const f = await generateSampleImageFile(sp);
                  await handleFile(f, sp.key === "tray" ? "tray" : "auto", sp.cropSlug);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  sp.key === "tray"
                    ? "border-canopy bg-green-50 text-canopy hover:bg-green-100"
                    : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-green-50 hover:border-green-400"
                }`}
              >
                {lang === "te" ? sp.labelTe : sp.labelEn}
              </button>
            ))}
          </div>
        </div>

        {apiErrorMsg && (
          <div
            data-testid="ai-error-banner"
            className="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs sm:text-sm font-bold text-red-950 flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
            <span>{apiErrorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-xs sm:text-sm font-bold text-amber-950">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Loading Skeleton While Calling AI */}
      {loading && (
        <div
          data-testid="ai-loading-skeleton"
          className="rounded-2xl border-2 border-emerald-200 bg-white p-5 shadow-md space-y-4 animate-pulse"
        >
          <div className="flex gap-2">
            <div className="h-6 w-36 rounded-lg bg-emerald-200" />
            <div className="h-6 w-28 rounded-lg bg-slate-200" />
            <div className="h-6 w-24 rounded-lg bg-amber-200" />
          </div>
          <div className="h-7 w-2/3 rounded-lg bg-slate-200" />
          <div className="h-16 w-full rounded-xl bg-sky-100" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-32 rounded-2xl bg-green-100" />
            <div className="h-32 rounded-2xl bg-red-100" />
          </div>
        </div>
      )}

      {/* Structured AI Diagnosis Card */}
      {!loading && activeScan && (
        <div
          data-testid="ai-diagnosis-card"
          className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-md space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="auto-identified-plant"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-black text-white"
                >
                  <Sprout className="h-3.5 w-3.5" />
                  {lang === "te" ? "గుర్తించిన పంట:" : "Detected Plant:"}{" "}
                  {activeScan.detected_plant || "Field Crop"}
                </span>
                <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-extrabold text-white">
                  {lang === "te" ? "వీక్షణ మోడ్:" : "View Mode:"}{" "}
                  {activeScan.scan_type === "whole_tray_or_bed" || isTray
                    ? lang === "te"
                      ? "నర్సరీ ట్రే"
                      : "Nursery Tray"
                    : lang === "te"
                    ? "పొలం మొక్క"
                    : "Field Plant"}
                </span>
                {activeScan.health_status && (
                  <span
                    className={`rounded-lg px-2.5 py-1 text-xs font-extrabold border ${
                      activeScan.health_status === "Healthy"
                        ? "bg-green-100 text-green-900 border-green-400"
                        : activeScan.health_status === "Critical"
                        ? "bg-red-100 text-red-900 border-red-400"
                        : "bg-amber-100 text-amber-900 border-amber-400"
                    }`}
                  >
                    {activeScan.health_status}
                  </span>
                )}
                <span
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold border ${
                    activeScan.ai_provider === "gemini-vision"
                      ? "bg-emerald-100 text-emerald-950 border-emerald-400"
                      : "bg-amber-100 text-amber-900 border-amber-300"
                  }`}
                >
                  {activeScan.ai_provider === "gemini-vision"
                    ? "Gemini Vision AI"
                    : activeScan.isOfflineLocal
                    ? "Offline solutions.json"
                    : "Local AI Fallback"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                  {lang === "te" && activeScan.predicted_class_te
                    ? activeScan.predicted_class_te
                    : activeScan.predicted_class}
                </h3>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-extrabold uppercase ${severityBadgeColor(
                    activeScan.severity
                  )}`}
                >
                  {t.severity}: {translateRiskLevel(activeScan.severity, lang)}
                </span>
              </div>
              <p className="mt-1 text-sm font-bold text-canopy">
                {t.confidence}: {activeScan.confidence.toFixed(1)}%
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleAddTask("next_task")}
              disabled={activeScan.task_added}
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-5 text-sm font-extrabold shadow-sm ${
                activeScan.task_added
                  ? "bg-green-100 text-green-900 border border-green-300"
                  : "bg-chilli text-white hover:bg-red-700"
              }`}
            >
              {activeScan.task_added ? <Check className="h-5 w-5" /> : <PlusCircle className="h-5 w-5" />}
              {activeScan.task_added
                ? t.treatmentAdded
                : lang === "te"
                ? "ఈరోజు పనుల్లో సేవ్ చేయి"
                : "Save to Today's Tasks"}
            </button>
          </div>

          {/* Recommended Next Task Banner (1-tap Add to Today's Tasks) */}
          {(activeScan.next_task || activeScan.next_task_te) && (
            <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-900">
                  {lang === "te" ? "తదుపరి తక్షణ పని (Next Task)" : "Recommended Next Action"}
                </div>
                <p className="text-sm font-extrabold text-slate-900 mt-0.5">
                  {lang === "te" && activeScan.next_task_te ? activeScan.next_task_te : activeScan.next_task}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleAddTask("next_task")}
                disabled={activeScan.task_added}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-canopy px-4 text-xs font-extrabold text-white hover:bg-leaf disabled:opacity-60"
              >
                <PlusCircle className="h-4 w-4" />
                {activeScan.task_added
                  ? lang === "te"
                    ? "ఈరోజు పనుల్లో చేర్చబడింది"
                    : "Added to Today"
                  : lang === "te"
                  ? "ఈరోజు పనుల్లో చేర్చు"
                  : "Add Next Task to Today"}
              </button>
            </div>
          )}

          {/* 2. Why It Happened (c) */}
          {(activeScan.meaning || activeScan.meaning_te) && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5 flex items-start gap-2.5">
              <Info className="h-5 w-5 text-sky-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-xs font-extrabold uppercase tracking-wider text-sky-900">
                  {lang === "te" ? "ఎందుకు జరిగింది (కారణం)" : "Why It Happened"}
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  {lang === "te" && activeScan.meaning_te ? activeScan.meaning_te : activeScan.meaning}
                </p>
              </div>
            </div>
          )}

          {/* 5. Nearby Plants at Risk (Clickable Warning Chips) */}
          {activeScan.nearby_risk_crops && activeScan.nearby_risk_crops.length > 0 && (
            <div
              data-testid="nearby-risk-crops"
              className="rounded-xl border-2 border-orange-300 bg-orange-50 px-3.5 py-2.5 flex flex-wrap items-center gap-2"
            >
              <span className="text-xs font-black uppercase text-orange-950 flex items-center gap-1">
                <AlertTriangle className="h-4 w-4 text-orange-700" />
                {lang === "te" ? "సమీప పంటలకు వ్యాప్తి ప్రమాదం (క్లిక్ చేయండి):" : "Nearby Plants at Risk (Tap to Protect):"}
              </span>
              {activeScan.nearby_risk_crops.map((rc) => (
                <button
                  key={rc}
                  type="button"
                  onClick={() =>
                    handleAskQuestion(
                      lang === "te"
                        ? `${activeScan.predicted_class} నుండి సమీపంలోని ${rc} పంటను ఎలా కాపాడాలి?`
                        : `How to protect nearby ${rc} from ${activeScan.predicted_class}?`
                    )
                  }
                  className="rounded-full bg-white border-2 border-orange-300 px-3 py-1 text-xs font-extrabold text-orange-900 hover:bg-orange-100 transition"
                >
                  {rc}
                </button>
              ))}
            </div>
          )}

          {/* Tray Metrics Grid (only in Whole Nursery Tray Overview Mode) */}
          {isTray && activeScan.tray_metrics && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border-2 border-green-200 bg-green-50 p-3.5">
                <div className="text-xs font-bold text-green-900 flex items-center gap-1">
                  <Sprout className="h-4 w-4" />
                  {t.germinationCoverage}
                </div>
                <div className="mt-1 text-2xl font-black text-canopy">
                  {activeScan.tray_metrics.germination_coverage_pct}%
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  {activeScan.tray_metrics.filled_cells_est} / {activeScan.tray_metrics.total_cells_grid} cells
                </div>
              </div>

              <div className="rounded-xl border-2 border-red-200 bg-red-50 p-3.5">
                <div className="text-xs font-bold text-red-900 flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" />
                  {t.emptyCellGaps}
                </div>
                <div className="mt-1 text-2xl font-black text-chilli">
                  {activeScan.tray_metrics.empty_cell_gaps_count} gaps
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  {activeScan.tray_metrics.empty_cell_gaps_pct}% bare cocopeat
                </div>
              </div>

              <div className="rounded-xl border-2 border-blue-200 bg-blue-50 p-3.5">
                <div className="text-xs font-bold text-blue-900 flex items-center gap-1">
                  <Droplets className="h-4 w-4" />
                  {t.surfaceMoistureRisk}
                </div>
                <div className="mt-1 text-2xl font-black text-blue-900">
                  {activeScan.tray_metrics.wet_surface_risk_pct}%
                </div>
                <div className="text-xs font-semibold text-blue-950">
                  {lang === "te" && activeScan.tray_metrics.moisture_status_te
                    ? activeScan.tray_metrics.moisture_status_te
                    : activeScan.tray_metrics.moisture_status}
                </div>
              </div>

              <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5">
                <div className="text-xs font-bold text-amber-950 flex items-center gap-1">
                  <Grid3X3 className="h-4 w-4" />
                  {t.yellowTrapCheck}
                </div>
                <div className="mt-1 text-xl font-black text-amber-950">
                  {activeScan.tray_metrics.yellow_trap_detected
                    ? lang === "te"
                      ? "అట్టలు కనిపించాయి"
                      : "Traps Visible"
                    : lang === "te"
                    ? "కనిపించలేదు"
                    : "None Spotted"}
                </div>
                <div className="text-xs font-semibold text-amber-900">
                  {activeScan.tray_metrics.yellow_trap_detected
                    ? "Inspect & count insects today"
                    : "Hang traps 6–8\" above canopy"}
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-5">
            {/* Visual Overlay (Grad-CAM or Tray 104-Cell Grid Segmentation) — hidden cleanly for text-only Q&A */}
            {(activeScan.gradcam_overlay_b64 || activeScan.original_thumb_b64) && (
              <div className="md:col-span-2 space-y-3">
                <div className="relative overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-900">
                  <img
                    src={showOverlay ? activeScan.gradcam_overlay_b64 : activeScan.original_thumb_b64}
                    alt={activeScan.predicted_class}
                    className="w-full h-64 object-contain"
                  />
                  <span className="absolute top-3 left-3 rounded-lg bg-black/75 px-2.5 py-1 text-xs font-bold text-white">
                    {showOverlay
                      ? isTray
                        ? "104-Cell Tray Grid Overlay"
                        : "Grad-CAM Focus"
                      : "Original Photo"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOverlay((v) => !v)}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
                >
                  <Eye className="h-4 w-4 text-canopy" />
                  {isTray ? "Tray Segmentation Overlay" : t.gradCamToggle}: {showOverlay ? "ON" : "OFF"}
                </button>

                {isTray && showOverlay && (
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className="rounded bg-green-100 px-2 py-0.5 text-green-900">Green: Filled Cell</span>
                    <span className="rounded bg-red-100 px-2 py-0.5 text-red-900">Red: Empty Gap</span>
                    <span className="rounded bg-blue-100 px-2 py-0.5 text-blue-900">Blue: Over-Wet</span>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">Yellow: Sticky Trap</span>
                  </div>
                )}

                {/* Top probabilities / surface ratios */}
                <div className="space-y-1.5 pt-1">
                  {Object.entries(activeScan.class_probabilities)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 4)
                    .map(([cls, prob]) => (
                      <div key={cls} className="text-xs">
                        <div className="flex justify-between font-semibold text-slate-700">
                          <span className="truncate pr-2">{cls}</span>
                          <span>{prob.toFixed(1)}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-0.5">
                          <div className="h-full bg-canopy rounded-full" style={{ width: `${Math.min(100, prob)}%` }} />
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Structured Treatment Sections: 3. Organic Prep Checklist + 4. Highlighted Chemical Rescue & Dose */}
            <div
              className={`${
                activeScan.gradcam_overlay_b64 || activeScan.original_thumb_b64
                  ? "md:col-span-3"
                  : "md:col-span-5"
              } space-y-4`}
            >
              {/* 3. Organic Treatment & Prep Steps (org + prep[]) */}
              <div className="rounded-2xl border-2 border-green-300 bg-green-50/75 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-black uppercase tracking-wide text-canopy flex items-center gap-1.5">
                    <Leaf className="h-4 w-4" />
                    {lang === "te"
                      ? "సేంద్రియ చికిత్స & తయారీ దశలు"
                      : "Organic Treatment & Prep Steps"}
                  </h4>
                  <button
                    type="button"
                    onClick={() => handleAddTask("organic")}
                    className="rounded-lg bg-white border border-green-300 px-2.5 py-1 text-[11px] font-extrabold text-canopy hover:bg-green-100"
                  >
                    + {lang === "te" ? "సేంద్రియ పని సేవ్" : "Add Organic"}
                  </button>
                </div>
                {(lang === "te" && activeScan.organic_treatment_te.length
                  ? activeScan.organic_treatment_te
                  : activeScan.organic_treatment
                ).map((step, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 text-sm font-semibold text-slate-900">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-black text-canopy shadow-sm border border-green-200">
                      {idx + 1}
                    </span>
                    <span>{step}</span>
                  </div>
                ))}
              </div>

              {/* 4. Chemical Rescue & Exact Dose (chem + dose) */}
              <div className="rounded-2xl border-2 border-red-300 bg-red-50/80 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-black uppercase tracking-wide text-red-900 flex items-center gap-1.5">
                    <FlaskConical className="h-4 w-4" />
                    {lang === "te"
                      ? "రసాయన చికిత్స & ఖచ్చితమైన మోతాదు"
                      : "Chemical Rescue & Exact Dose"}
                  </h4>
                  <button
                    type="button"
                    onClick={() => handleAddTask("chemical")}
                    className="rounded-lg bg-white border border-red-300 px-2.5 py-1 text-[11px] font-extrabold text-red-900 hover:bg-red-100"
                  >
                    + {lang === "te" ? "రసాయన పని సేవ్" : "Add Rescue"}
                  </button>
                </div>
                {(lang === "te" && activeScan.chemical_treatment_te.length
                  ? activeScan.chemical_treatment_te
                  : activeScan.chemical_treatment
                ).map((step, idx) => (
                  <p key={idx} className="text-sm font-bold text-slate-900">
                    {step}
                  </p>
                ))}
                {activeScan.dose_rate && (
                  <div className="rounded-xl bg-white border border-red-200 px-3 py-2 text-xs font-extrabold text-red-950">
                    {lang === "te" ? "మోతాదు & విధానం:" : "Exact Rate & Method:"} {activeScan.dose_rate}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pending Offline Scans */}
      {pendingScans.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-2">
          <h4 className="font-extrabold text-amber-950 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            {lang === "te" ? "సింక్ కోసం వేచి ఉన్న ఫోటోలు" : "Pending Server Sync Photos"} ({pendingScans.length})
          </h4>
          <div className="flex flex-wrap gap-3">
            {pendingScans.map((ps) => (
              <div key={ps.client_id} className="rounded-xl bg-white p-2 border border-amber-200 flex items-center gap-2">
                <img src={ps.dataUrl} alt={ps.filename} className="h-12 w-12 rounded-lg object-cover" />
                <span className="text-xs font-bold text-slate-800">{ps.filename}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Scans History */}
      {scans.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-lg font-extrabold text-slate-900">{t.recentScans}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {scans.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setActiveScan(sc)}
                className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition-all ${
                  activeScan?.id === sc.id ? "border-canopy bg-green-50" : "border-slate-200 bg-white"
                }`}
              >
                {sc.original_thumb_b64 ? (
                  <img
                    src={sc.original_thumb_b64}
                    alt={sc.predicted_class}
                    className="h-14 w-14 rounded-xl object-cover shrink-0 border border-slate-200"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-canopy shrink-0">
                    <MessageSquareText className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-slate-900">
                    {lang === "te" && sc.predicted_class_te ? sc.predicted_class_te : sc.predicted_class}
                  </div>
                  <div className="text-xs font-bold text-canopy">
                    {sc.scan_mode === "tray" ? "Tray Overview · " : ""}
                    {sc.confidence.toFixed(1)}% · {translateRiskLevel(sc.severity, lang)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
