import React, { useState } from "react";
import {
  AlertTriangle,
  Bell,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  CloudRain,
  Droplets,
  Eye,
  Filter,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Sun,
  Sunset,
  Thermometer,
  X,
} from "lucide-react";
import cropTimelinesData from "../data/cropTimelines.json";
import {
  AlertItem,
  Batch,
  CropCycle,
  CropProfile,
  DailyTask,
  DiseaseRiskForecast,
  FieldParcel,
  Lang,
} from "../types";
import { UI_TEXT, translateRiskLevel } from "../lib/i18n";
import {
  StepRowThumbnail,
  TimelineEntryLike,
  VisualDoseCard,
  computeScaledDoseSummary,
  resolveTaskVisualContext,
} from "./VisualDoseCard";

const TIMELINES = cropTimelinesData as Record<string, TimelineEntryLike>;

interface TodayDashboardProps {
  lang: Lang;
  tasks: DailyTask[];
  alerts: AlertItem[];
  forecasts: DiseaseRiskForecast[];
  crops: CropProfile[];
  batches?: Batch[];
  parcels: FieldParcel[];
  cropCycles: CropCycle[];
  onToggleTask: (task: DailyTask, completed: boolean, voiceNote?: string) => void;
  onAddTask: (payload: {
    title: string;
    shift: string;
    category: string;
    priority: string;
    crop_slug: string;
    priority_tag: string;
    voice_note: string;
  }) => void;
  onAckAlert: (id: number) => void;
  onGenerateTasks: () => void;
  onRefreshWeather: () => Promise<void>;
  onOpenScanner: () => void;
  onOpenFertilizers: () => void;
  onOpenPlanner: () => void;
}

export const TodayDashboard: React.FC<TodayDashboardProps> = ({
  lang,
  tasks,
  alerts,
  forecasts,
  crops,
  batches = [],
  parcels,
  cropCycles,
  onToggleTask,
  onAddTask,
  onAckAlert,
  onGenerateTasks,
  onRefreshWeather,
  onOpenScanner,
  onOpenFertilizers,
  onOpenPlanner,
}) => {
  const t = UI_TEXT[lang];
  const [showWeatherDetails, setShowWeatherDetails] = useState(false);
  const [refreshingWeather, setRefreshingWeather] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showAddTask, setShowAddTask] = useState(false);
  const [activeVisualTask, setActiveVisualTask] = useState<DailyTask | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newShift, setNewShift] = useState<"morning" | "evening">("morning");
  const [newCategory, setNewCategory] = useState("irrigation");
  const [newCropSlug, setNewCropSlug] = useState("green-chilli");
  const [noteInput, setNoteInput] = useState("");
  const [listeningTaskId, setListeningTaskId] = useState<number | "new" | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [draftNote, setDraftNote] = useState("");

  // Multi-Crop Priority & Status Filters
  const [cropFilter, setCropFilter] = useState<string>("all");
  const [parcelFilter, setParcelFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "done">("all");

  const todayStr = new Date().toISOString().slice(0, 10);
  const baseTasks = tasks.filter(
    (tk) => tk.task_date === todayStr || tk.task_date <= todayStr || tasks.length <= 15
  );
  const filteredTasks = baseTasks.filter((tk) => {
    if (cropFilter !== "all" && tk.crop_slug !== cropFilter && tk.crop_slug !== "all") return false;
    if (parcelFilter !== "all" && String(tk.parcel_id) !== parcelFilter) return false;
    if (priorityFilter !== "all" && (tk.priority_tag || "routine") !== priorityFilter) return false;
    if (statusFilter === "pending" && tk.completed) return false;
    if (statusFilter === "done" && !tk.completed) return false;
    return true;
  });

  const morningTasks = filteredTasks.filter((tk) => tk.shift === "morning");
  const eveningTasks = filteredTasks.filter((tk) => tk.shift !== "morning");
  const doneCount = baseTasks.filter((tk) => tk.completed).length;
  const pct = baseTasks.length ? Math.round((doneCount / baseTasks.length) * 100) : 0;

  const startVoiceCapture = (target: number | "new") => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      if (target === "new") {
        setNoteInput((prev) => prev || (lang === "te" ? "నారుమడి తనిఖీ పూర్తయింది" : "Checked trays; moisture optimal"));
      } else {
        setEditingNoteId(target);
        setDraftNote(lang === "te" ? "నారు ఆరోగ్యంగా ఉంది" : "Seedlings look healthy");
      }
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const recognition = new (SpeechRec as any)();
      recognition.lang = lang === "te" ? "te-IN" : "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setListeningTaskId(target);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        if (target === "new") {
          setNoteInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        } else {
          const tk = tasks.find((x) => x.id === target);
          if (tk) {
            onToggleTask(tk, tk.completed, transcript);
          }
        }
        setListeningTaskId(null);
      };
      recognition.onerror = () => setListeningTaskId(null);
      recognition.onend = () => setListeningTaskId(null);
      recognition.start();
    } catch {
      setListeningTaskId(null);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddTask({
      title: newTitle.trim(),
      shift: newShift,
      category: newCategory,
      priority: newCategory === "spray" || newCategory === "land_prep" ? "high" : "normal",
      crop_slug: newCropSlug,
      priority_tag:
        newCategory === "spray"
          ? "urgent_disease"
          : newCategory === "land_prep"
          ? "land_prep"
          : newCategory === "fermentation"
          ? "feeding"
          : "routine",
      voice_note: noteInput.trim(),
    });
    setNewTitle("");
    setNoteInput("");
  };

  const renderTaskCard = (task: DailyTask) => {
    const title = lang === "te" && task.title_te ? task.title_te : task.title;
    const desc = lang === "te" && task.description_te ? task.description_te : task.description;
    const isEditing = editingNoteId === task.id;
    const vctx = resolveTaskVisualContext(task, TIMELINES, batches, parcels, cropCycles);
    const scaled = computeScaledDoseSummary(
      vctx.step.dose_balanced,
      vctx.scaleUnit,
      vctx.scaleValue
    );

    return (
      <div
        key={task.id}
        className={`rounded-2xl border-2 p-4 transition-all ${
          task.completed
            ? "border-green-200 bg-green-50/70 opacity-85"
            : task.priority === "high"
            ? "border-amber-400 bg-white shadow-sm"
            : "border-slate-200 bg-white shadow-sm"
        }`}
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => onToggleTask(task, !task.completed)}
            aria-label={`Toggle ${title}`}
            className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-canopy active:scale-95"
          >
            {task.completed ? (
              <CheckCircle2 className="h-7 w-7 text-green-700" />
            ) : (
              <Circle className="h-7 w-7 text-slate-400" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-base font-bold leading-snug ${
                  task.completed ? "line-through text-slate-500" : "text-slate-900"
                }`}
              >
                {title}
              </span>
              {task.lead_time_hours > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-900">
                  <Clock className="h-3.5 w-3.5" />
                  {task.lead_time_hours}h {t.leadTimeBadge}
                </span>
              )}
              {task.priority_tag === "urgent_disease" && (
                <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-extrabold text-red-900">
                  {t.prioUrgent}
                </span>
              )}
              {task.priority_tag === "land_prep" && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-900">
                  {t.prioLandPrep}
                </span>
              )}
              {task.priority_tag === "feeding" && (
                <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-extrabold text-purple-900">
                  {t.prioFeeding}
                </span>
              )}
              {task.stage_number && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                  Stage {task.stage_number}
                </span>
              )}
            </div>

            {desc && <p className="mt-1 text-sm text-slate-700">{desc}</p>}

            {/* Live Scaled Crop + Batch/Plot Context Pill */}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-extrabold">
              <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-canopy">
                {lang === "te" ? vctx.cropNameTe : vctx.cropName} · {vctx.dasLabel} · {vctx.scaleValue}{" "}
                {vctx.scaleUnit === "trays" ? "trays" : "Guntas"}
              </span>
              <span className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-blue-950">
                {scaled.batchPhrase}
              </span>
            </div>

            {task.voice_note && !isEditing && (
              <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 border border-emerald-200">
                🎙️ {task.voice_note}
              </div>
            )}

            {isEditing && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder={t.addVoiceNote}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    onToggleTask(task, task.completed, draftNote);
                    setEditingNoteId(null);
                  }}
                  className="rounded-xl bg-canopy px-3 py-2 text-xs font-bold text-white"
                >
                  Save
                </button>
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => startVoiceCapture(task.id)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                {listeningTaskId === task.id ? (
                  <>
                    <MicOff className="h-4 w-4 text-chilli animate-pulse" />
                    {t.listening}
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-canopy" />
                    {t.addVoiceNote}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveVisualTask(task)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border-2 border-canopy/30 bg-green-50 px-3 py-1 text-xs font-extrabold text-canopy hover:bg-green-100"
              >
                <StepRowThumbnail step={vctx.step} cropSlug={vctx.cropId} />
                <Eye className="h-4 w-4 shrink-0" />
                <span>{lang === "te" ? "దృశ్య గైడ్ చూడు" : "Show Visual Guide"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingNoteId(isEditing ? null : task.id);
                  setDraftNote(task.voice_note || "");
                }}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {lang === "te" ? "టైప్ నోట్" : "Type Note"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Camera-first CTA + Progress Card */}
      <div className="grid gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={onOpenScanner}
          className="md:col-span-2 flex items-center justify-between rounded-2xl bg-gradient-to-r from-canopy to-leaf p-5 text-left text-white shadow-md active:scale-[0.99] transition-transform"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold uppercase tracking-wide">
              <Sparkles className="h-3.5 w-3.5" />
              MobileNetV3 + Grad-CAM
            </span>
            <h2 className="mt-2 text-xl sm:text-2xl font-extrabold">{t.scanLeafCta}</h2>
            <p className="mt-1 text-sm text-green-100">
              {lang === "te"
                ? "ఆకు ముడత, నారుకుళ్ళు, మచ్చ తెగులు & పోషక లోపాలను సెకన్లలో గుర్తించండి"
                : "Instant offline-queued diagnosis for CLCV, Damping-Off, Leaf Spot & Thrips"}
            </p>
          </div>
          <div className="ml-4 flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white text-canopy shadow-lg">
            <Camera className="h-9 w-9" />
          </div>
        </button>

        <div className="rounded-2xl border-2 border-green-200 bg-white p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-700">{t.taskProgress}</span>
            <span className="text-2xl font-black text-canopy">{pct}%</span>
          </div>
          <div className="mt-3 h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-leaf transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>
              {doneCount} / {baseTasks.length} {lang === "te" ? "పూర్తి" : "completed"} · {cropCycles.length}{" "}
              {lang === "te" ? "పంటలు" : "active crops"}
            </span>
            <button
              type="button"
              onClick={onGenerateTasks}
              className="inline-flex items-center gap-1 text-canopy hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t.generateTasks}
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="mt-2 w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-sprout text-xs font-extrabold text-canopy border border-green-300 hover:bg-green-200/70"
          >
            <CalendarDays className="h-4 w-4" />
            {lang === "te" ? "సీజన్ గైడ్ & సరిహద్దు పంట తెరవండి" : "Open Season Guide & Barrier Plan"}
          </button>
        </div>
      </div>

      {/* Quick Weather & Disease Risk Card (Collapsible 7-Day Open-Meteo Summary) */}
      {forecasts.length > 0 && (
        <section className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-canopy" />
              <span className="text-sm font-black text-slate-900">
                {lang === "te" ? "వాతావరణం & తెగులు ప్రమాద అంచనా" : "Quick Weather & Disease Risk"}
              </span>
              <span className="text-xs font-bold text-slate-500">
                ({forecasts[0].location_name})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={refreshingWeather}
                onClick={async () => {
                  setRefreshingWeather(true);
                  try {
                    await onRefreshWeather();
                  } finally {
                    setRefreshingWeather(false);
                  }
                }}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingWeather ? "animate-spin" : ""}`} />
                {lang === "te" ? "అప్‌డేట్" : "Refresh"}
              </button>
              <button
                type="button"
                onClick={() => setShowWeatherDetails((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-green-50 border border-green-300 px-3 text-xs font-extrabold text-canopy"
              >
                {showWeatherDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                {showWeatherDetails ? "Hide 7-Day" : "7-Day Forecast"}
              </button>
            </div>
          </div>

          {/* Today's Quick Strip */}
          {(() => {
            const f0 = forecasts[0];
            const pill = (lvl: string) =>
              lvl === "High"
                ? "bg-red-100 text-red-900 border-red-300"
                : lvl === "Moderate"
                ? "bg-amber-100 text-amber-900 border-amber-300"
                : "bg-green-100 text-green-900 border-green-300";
            return (
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-800">
                  <Thermometer className="h-3.5 w-3.5 text-orange-600" />
                  {f0.temp_max_c}°/{f0.temp_min_c}°C
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-800">
                  <Droplets className="h-3.5 w-3.5 text-sky-600" />
                  {f0.humidity_pct}% RH
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-800">
                  <CloudRain className="h-3.5 w-3.5 text-blue-700" />
                  {f0.rain_mm}mm
                </span>
                <span className={`rounded-full border px-2.5 py-1 ${pill(f0.damping_off_level)}`}>
                  Root-Rot / Damping-Off: {translateRiskLevel(f0.damping_off_level, lang)}
                </span>
                <span className={`rounded-full border px-2.5 py-1 ${pill(f0.clcv_vector_level)}`}>
                  CLCV / Whitefly: {translateRiskLevel(f0.clcv_vector_level, lang)}
                </span>
                <span className={`rounded-full border px-2.5 py-1 ${pill(f0.fungal_spot_level)}`}>
                  Mildew / Spot: {translateRiskLevel(f0.fungal_spot_level, lang)}
                </span>
              </div>
            );
          })()}

          {showWeatherDetails && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-slate-100">
              {forecasts.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="font-black text-slate-900 flex justify-between">
                    <span>{f.forecast_date}</span>
                    <span>{f.temp_max_c}°C · {f.humidity_pct}%</span>
                  </div>
                  <div className="text-slate-700 font-semibold">
                    Rain: {f.rain_mm}mm · Wet: {f.leaf_wetness_hours}h
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {lang === "te" && f.advisory_te ? f.advisory_te : f.advisory}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Priority Alert Banners */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-chilli" />
          <h3 className="text-lg font-extrabold text-slate-900">{t.priorityAlerts}</h3>
        </div>
        {alerts.length === 0 ? (
          <div className="rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
            {t.noAlerts}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {alerts.map((al) => {
              const isHigh = al.severity === "high";
              const isFerm = al.alert_type === "fermentation";
              return (
                <div
                  key={al.id}
                  className={`rounded-2xl border-2 p-4 flex items-start justify-between gap-3 ${
                    isHigh
                      ? "border-red-300 bg-red-50"
                      : isFerm
                      ? "border-purple-300 bg-purple-50"
                      : "border-amber-300 bg-amber-50"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle
                        className={`h-5 w-5 shrink-0 ${
                          isHigh ? "text-chilli" : isFerm ? "text-purple-700" : "text-amber-700"
                        }`}
                      />
                      <span className="font-extrabold text-slate-900">
                        {lang === "te" && al.title_te ? al.title_te : al.title}
                      </span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-xs font-bold uppercase text-slate-800 border border-slate-200">
                        {translateRiskLevel(al.severity, lang)} · {al.lead_hours}h
                      </span>
                    </div>
                    <p className="text-sm text-slate-800">
                      {lang === "te" && al.message_te ? al.message_te : al.message}
                    </p>
                    {isFerm && (
                      <button
                        type="button"
                        onClick={onOpenFertilizers}
                        className="mt-1 inline-flex items-center gap-1 rounded-lg bg-purple-700 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        {lang === "te" && al.action_label_te ? al.action_label_te : al.action_label}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onAckAlert(al.id)}
                    aria-label={t.ackAlert}
                    className="rounded-xl p-2 text-slate-600 hover:bg-white/70"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Collapsible Multi-Crop, Parcel & Priority Filters */}
      <section className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 min-h-[36px]"
          >
            <Filter className="h-4 w-4 text-canopy" />
            {lang === "te" ? "పంట & ప్రాధాన్యత ఫిల్టర్లు" : "Filter Tasks by Crop, Plot & Priority"}
            {showFilters ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: t.statusAll },
                { id: "pending", label: t.statusPending },
                { id: "done", label: t.statusDone },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold border ${
                  statusFilter === st.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-300"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {showFilters && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                value={cropFilter}
                onChange={(e) => setCropFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-bold"
              >
                <option value="all">{t.allCrops}</option>
                {crops.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {lang === "te" ? `${c.name_te} (${c.name})` : c.name}
                  </option>
                ))}
              </select>

              <select
                value={parcelFilter}
                onChange={(e) => setParcelFilter(e.target.value)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-bold"
              >
                <option value="all">{t.allParcels}</option>
                {parcels.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.parcel_name} ({p.area_guntas} Guntas)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { id: "all", label: t.allPriorities, cls: "bg-slate-100 text-slate-800 border-slate-300" },
                { id: "urgent_disease", label: t.prioUrgent, cls: "bg-red-100 text-red-900 border-red-300" },
                { id: "land_prep", label: t.prioLandPrep, cls: "bg-amber-100 text-amber-900 border-amber-300" },
                { id: "feeding", label: t.prioFeeding, cls: "bg-purple-100 text-purple-900 border-purple-300" },
                { id: "routine", label: t.prioRoutine, cls: "bg-green-100 text-green-900 border-green-300" },
              ].map((pf) => (
                <button
                  key={pf.id}
                  type="button"
                  onClick={() => setPriorityFilter(pf.id)}
                  className={`rounded-xl border-2 px-3 py-1.5 text-xs font-extrabold transition ${pf.cls} ${
                    priorityFilter === pf.id ? "ring-2 ring-slate-900 scale-[1.02]" : "opacity-80 hover:opacity-100"
                  }`}
                >
                  {pf.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Morning & Evening Task Lists */}
      {activeVisualTask && (() => {
        const vctx = resolveTaskVisualContext(activeVisualTask, TIMELINES, batches, parcels, cropCycles);
        return (
          <div className="rounded-2xl border-2 border-canopy bg-emerald-50/75 p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-canopy">
                {lang === "te" ? vctx.cropNameTe : vctx.cropName} · {vctx.parcelName}
              </span>
              <button
                type="button"
                onClick={() => setActiveVisualTask(null)}
                aria-label="Close Visual Guide"
                className="rounded-xl bg-white p-1.5 text-slate-700 border border-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-w-2xl mx-auto">
              <VisualDoseCard
                key={`today-${activeVisualTask.id}-${vctx.cropId}-${vctx.step.stepKey || vctx.step.step_number}`}
                lang={lang}
                step={vctx.step}
                cropSlug={vctx.cropId}
                cropName={lang === "te" ? vctx.cropNameTe : vctx.cropName}
                scaleUnit={vctx.scaleUnit}
                scaleValue={vctx.scaleValue}
                formattedDate={activeVisualTask.task_date}
                timingTag={`${vctx.dasLabel} · ${activeVisualTask.task_date}`}
                parcelName={vctx.parcelName}
              />
            </div>
          </div>
        );
      })()}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl bg-amber-100/80 px-4 py-2.5 border border-amber-200">
            <Sun className="h-5 w-5 text-amber-700" />
            <h3 className="text-base font-extrabold text-amber-950">
              {t.morningShift} ({morningTasks.length})
            </h3>
          </div>
          <div className="space-y-3">{morningTasks.map(renderTaskCard)}</div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl bg-indigo-100/80 px-4 py-2.5 border border-indigo-200">
            <Sunset className="h-5 w-5 text-indigo-800" />
            <h3 className="text-base font-extrabold text-indigo-950">
              {t.eveningShift} ({eveningTasks.length})
            </h3>
          </div>
          <div className="space-y-3">{eveningTasks.map(renderTaskCard)}</div>
        </section>
      </div>

      {/* Collapsible Quick Add Field Task + Voice Note */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <button
          type="button"
          onClick={() => setShowAddTask((v) => !v)}
          className="w-full flex items-center justify-between text-base font-extrabold text-slate-900 min-h-[40px]"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-canopy" />
            {t.addTaskTitle}
          </span>
          {showAddTask ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
        </button>

        {showAddTask && (
          <form onSubmit={handleCreate} className="space-y-3 pt-2 border-t border-slate-100">
            <div className="grid gap-3 sm:grid-cols-5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  lang === "te" ? "ఉదా: 21 ట్రేలకు ఉదయం వేప పిచికారీ..." : "e.g. Inspect Ridge Gourd pandal trellis"
                }
                className="sm:col-span-2 min-h-[46px] rounded-xl border-2 border-slate-300 px-3.5 text-sm font-medium"
              />
              <select
                value={newCropSlug}
                onChange={(e) => setNewCropSlug(e.target.value)}
                className="min-h-[46px] rounded-xl border-2 border-slate-300 px-3 text-sm font-semibold"
              >
                {crops.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {lang === "te" ? c.name_te : c.name}
                  </option>
                ))}
              </select>
              <select
                value={newShift}
                onChange={(e) => setNewShift(e.target.value as "morning" | "evening")}
                className="min-h-[46px] rounded-xl border-2 border-slate-300 px-3 text-sm font-semibold"
              >
                <option value="morning">{t.morningShift}</option>
                <option value="evening">{t.eveningShift}</option>
              </select>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="min-h-[46px] rounded-xl border-2 border-slate-300 px-3 text-sm font-semibold"
              >
                <option value="irrigation">Irrigation / Mist</option>
                <option value="land_prep">Land Prep / Drainage</option>
                <option value="spray">Urgent Disease Spray</option>
                <option value="fermentation">Feeding / Fermentation</option>
                <option value="cover">Trellis / Cover</option>
                <option value="trap">Sticky Trap</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder={t.addVoiceNote}
                className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm"
              />
              <button
                type="button"
                onClick={() => startVoiceCapture("new")}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-slate-50 px-4 text-sm font-bold text-slate-800"
              >
                <Mic className="h-4 w-4 text-canopy" />
                {listeningTaskId === "new" ? t.listening : "Dictate"}
              </button>
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-canopy px-5 text-sm font-bold text-white hover:bg-leaf"
              >
                <Plus className="h-5 w-5" />
                {t.addTaskBtn}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
