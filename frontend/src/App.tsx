import React, { useCallback, useEffect, useState } from "react";
import {
  Beaker,
  CalendarDays,
  Camera,
  CheckSquare,
  Key,
  Languages,
  RefreshCw,
  Settings,
  Sprout,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  ackAlert,
  addTreatmentTaskFromScan,
  askPlantOnlineOrOffline,
  checkBackendHealth,
  createTaskOnlineOrOffline,
  fetchAlerts,
  fetchBatches,
  fetchCropCycles,
  fetchCrops,
  fetchForecasts,
  fetchParcels,
  fetchRecipes,
  fetchScans,
  fetchTasks,
  generateTodayTasks,
  getPendingSyncCount,
  getStoredGeminiKey,
  predictLeafOrQueue,
  refreshOutbreakForecast,
  saveGeminiApiKey,
  syncPendingOfflineData,
  toggleTaskOnlineOrOffline,
} from "./lib/api";
import { getPendingLeafScans } from "./lib/offlineDb";
import { UI_TEXT } from "./lib/i18n";
import {
  AlertItem,
  Batch,
  CropCycle,
  CropProfile,
  DailyTask,
  DiseaseRiskForecast,
  FertilizerRecipe,
  FieldParcel,
  Lang,
  LeafScan,
  PendingLeafScan,
} from "./types";
import { TodayDashboard } from "./components/TodayDashboard";
import { SeasonPlannerView } from "./components/SeasonPlannerView";
import { LeafDoctorView } from "./components/LeafDoctorView";
import { FertilizerHubView } from "./components/FertilizerHubView";
import { ApiKeyModal } from "./components/ApiKeyModal";

type TabId = "today" | "planner" | "scan" | "fertilizers";

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem("chilli_lang");
    return saved === "te" ? "te" : "en";
  });
  const [tab, setTab] = useState<TabId>("today");
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [backendError, setBackendError] = useState<string>("");
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(() => Boolean(getStoredGeminiKey()));
  const [showApiKeyModal, setShowApiKeyModal] = useState<boolean>(false);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [syncing, setSyncing] = useState<boolean>(false);

  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [forecasts, setForecasts] = useState<DiseaseRiskForecast[]>([]);
  const [recipes, setRecipes] = useState<FertilizerRecipe[]>([]);
  const [crops, setCrops] = useState<CropProfile[]>([]);
  const [cropCycles, setCropCycles] = useState<CropCycle[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [parcels, setParcels] = useState<FieldParcel[]>([]);
  const [scans, setScans] = useState<LeafScan[]>([]);
  const [pendingScans, setPendingScans] = useState<PendingLeafScan[]>([]);

  const t = UI_TEXT[lang];

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "te" : "en";
    setLang(next);
    localStorage.setItem("chilli_lang", next);
  };

  const loadAll = useCallback(async () => {
    const [
      tks,
      al,
      fc,
      rc,
      cr,
      cy,
      bt,
      pr,
      sc,
      pCount,
      pScans,
    ] = await Promise.all([
      fetchTasks(),
      fetchAlerts(),
      fetchForecasts(),
      fetchRecipes(),
      fetchCrops(),
      fetchCropCycles(),
      fetchBatches(),
      fetchParcels(),
      fetchScans(),
      getPendingSyncCount(),
      getPendingLeafScans(),
    ]);
    setTasks(tks);
    setAlerts(al);
    setForecasts(fc);
    setRecipes(rc);
    setCrops(cr);
    setCropCycles(cy);
    setBatches(bt);
    setParcels(pr);
    setScans(sc);
    setPendingCount(pCount);
    setPendingScans(pScans);
  }, []);

  const refreshBackendStatus = useCallback(async () => {
    const status = await checkBackendHealth();
    setBackendConnected(status.connected);
    setBackendError(status.error || "");
    if (typeof status.geminiConfigured === "boolean") {
      setGeminiConfigured(status.geminiConfigured);
    }
    return status.connected;
  }, []);

  const handleSync = useCallback(async () => {
    if (!navigator.onLine) return;
    setSyncing(true);
    try {
      const ok = await refreshBackendStatus();
      if (ok) {
        await syncPendingOfflineData();
      }
      await loadAll();
    } finally {
      setSyncing(false);
    }
  }, [loadAll, refreshBackendStatus]);

  useEffect(() => {
    loadAll();
    refreshBackendStatus();
    const healthTimer = setInterval(refreshBackendStatus, 30000);
    const onOnline = () => {
      setOnline(true);
      handleSync();
    };
    const onOffline = () => {
      setOnline(false);
      setBackendConnected(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      clearInterval(healthTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [loadAll, handleSync, refreshBackendStatus]);

  const handleToggleTask = async (task: DailyTask, completed: boolean, voiceNote?: string) => {
    setTasks((prev) =>
      prev.map((x) => (x.id === task.id ? { ...x, completed, voice_note: voiceNote ?? x.voice_note } : x))
    );
    await toggleTaskOnlineOrOffline(task, completed, voiceNote);
    setPendingCount(await getPendingSyncCount());
  };

  const handleAddTask = async (payload: {
    title: string;
    shift: string;
    category: string;
    priority: string;
    crop_slug: string;
    priority_tag: string;
    voice_note: string;
  }) => {
    const res = await createTaskOnlineOrOffline({
      title: payload.title,
      title_te: "",
      description: "",
      description_te: "",
      task_date: new Date().toISOString().slice(0, 10),
      shift: payload.shift,
      category: payload.category,
      priority: payload.priority,
      priority_tag: payload.priority_tag,
      stage_number: 2,
      crop_slug: payload.crop_slug,
      lead_time_hours: 0,
      source: "manual",
      batch_id: null,
      parcel_id: null,
      crop_cycle_id: null,
      recipe_id: null,
      completed: false,
      voice_note: payload.voice_note,
    });
    setTasks((prev) => [res.task, ...prev]);
    setPendingCount(await getPendingSyncCount());
  };

  const handleAckAlert = async (id: number) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
    await ackAlert(id);
  };

  const handleTogglePlannerStep = async (params: {
    clientId: string;
    title: string;
    titleTe: string;
    description: string;
    taskDate: string;
    cropSlug: string;
    cropName?: string;
    stepKey?: string;
    das?: string;
    parcelName?: string;
    scaleUnit?: "trays" | "guntas";
    scaleValue?: number;
    stageNumber: number;
    priorityTag: string;
    completed: boolean;
  }) => {
    const existing = tasks.find((tk) => tk.client_id === params.clientId);
    if (existing) {
      await handleToggleTask(existing, params.completed);
    } else {
      const res = await createTaskOnlineOrOffline({
        client_id: params.clientId,
        title: params.title,
        title_te: params.titleTe,
        description: params.description,
        description_te: "",
        task_date: params.taskDate,
        shift: "morning",
        category: params.priorityTag === "land_prep" ? "land_prep" : "feeding",
        priority: "high",
        priority_tag: params.priorityTag,
        stage_number: params.stageNumber,
        crop_slug: params.cropSlug,
        crop_name: params.cropName || "",
        step_key: params.stepKey || "",
        das: params.das || "",
        parcel_name: params.parcelName || "",
        scale_unit: params.scaleUnit || "guntas",
        scale_value: params.scaleValue ?? 10,
        lead_time_hours: 24,
        source: "season_planner",
        batch_id: null,
        parcel_id: null,
        crop_cycle_id: null,
        recipe_id: null,
        completed: params.completed,
        voice_note: "",
      });
      setTasks((prev) => [res.task, ...prev]);
      setPendingCount(await getPendingSyncCount());
    }
  };

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: "today", label: t.navToday, icon: <CheckSquare className="h-5 w-5" /> },
    { id: "planner", label: t.navPlanner, icon: <CalendarDays className="h-5 w-5" /> },
    { id: "scan", label: t.navScan, icon: <Camera className="h-5 w-5" /> },
    { id: "fertilizers", label: t.navFertilizers, icon: <Beaker className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-sunbg pb-24 md:pb-10">
      {/* High-Contrast Top Header */}
      <header className="sticky top-0 z-30 border-b-2 border-green-900/15 bg-canopy text-white shadow-md no-print">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 border border-white/20">
              <Sprout className="h-6 w-6 text-green-300" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black tracking-tight leading-none">{t.appTitle}</h1>
              <p className="text-[11px] sm:text-xs font-medium text-green-200 mt-0.5">{t.appSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* API Backend Connection Status Indicator */}
            <button
              type="button"
              onClick={handleSync}
              title={
                backendConnected
                  ? "FastAPI backend /api/health connected"
                  : `Backend unreachable: ${backendError || "Offline"} (Click to retry)`
              }
              data-testid="api-status-badge"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold border ${
                backendConnected && online
                  ? "border-green-400/50 bg-green-800/80 text-green-100"
                  : "border-amber-400 bg-amber-400 text-slate-950"
              }`}
            >
              {backendConnected && online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
              <span className="hidden sm:inline">
                {backendConnected && online ? t.backendConnected : t.backendOffline}
              </span>
              {pendingCount > 0 && (
                <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-black text-canopy">
                  <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
                  {pendingCount}
                </span>
              )}
            </button>

            {/* BYOK Settings / API Key Button */}
            <button
              type="button"
              onClick={() => setShowApiKeyModal(true)}
              data-testid="header-api-key-btn"
              title={
                geminiConfigured
                  ? "Live AI Ready (saved in browser localStorage)"
                  : "No Key — Offline Guide Mode (Click to add free Gemini API key)"
              }
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold border ${
                geminiConfigured
                  ? "border-emerald-300/60 bg-emerald-800/80 text-emerald-50 hover:bg-emerald-700"
                  : "border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200"
              }`}
            >
              <Settings className="h-3.5 w-3.5 hidden sm:inline" />
              <Key className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{lang === "te" ? "API కీ" : "API Key"}</span>
              <span
                className={`h-2 w-2 rounded-full ${geminiConfigured ? "bg-emerald-300" : "bg-amber-600"}`}
                aria-hidden="true"
              />
            </button>

            {/* Instant English / Telugu Toggle */}
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-black text-canopy shadow hover:bg-green-50"
            >
              <Languages className="h-4 w-4" />
              {lang === "en" ? "తెలుగు" : "English"}
            </button>
          </div>
        </div>

        {/* Desktop Nav Tabs */}
        <nav className="hidden md:block bg-green-950/35 border-t border-white/10">
          <div className="mx-auto flex max-w-6xl gap-2 px-4 py-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold transition ${
                  tab === item.id
                    ? "bg-white text-canopy shadow"
                    : "text-green-100 hover:bg-white/10"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6">
        {tab === "today" && (
          <TodayDashboard
            lang={lang}
            tasks={tasks}
            alerts={alerts}
            forecasts={forecasts}
            crops={crops}
            batches={batches}
            parcels={parcels}
            cropCycles={cropCycles}
            onToggleTask={handleToggleTask}
            onAddTask={handleAddTask}
            onAckAlert={handleAckAlert}
            onGenerateTasks={async () => {
              await generateTodayTasks();
              await loadAll();
            }}
            onRefreshWeather={async () => {
              await refreshOutbreakForecast({
                latitude: 18.615,
                longitude: 79.375,
                location_name: "Peddapalli / Dhulikatta, Telangana",
                crop_age_days: 22,
              });
              await loadAll();
            }}
            onOpenScanner={() => setTab("scan")}
            onOpenFertilizers={() => setTab("fertilizers")}
            onOpenPlanner={() => setTab("planner")}
          />
        )}

        {tab === "planner" && (
          <SeasonPlannerView
            lang={lang}
            crops={crops}
            tasks={tasks}
            forecasts={forecasts}
            onTogglePlannerStep={handleTogglePlannerStep}
          />
        )}

        {tab === "scan" && (
          <LeafDoctorView
            lang={lang}
            backendConnected={backendConnected && online}
            geminiConfigured={geminiConfigured}
            crops={crops}
            cropCycles={cropCycles}
            batches={batches}
            parcels={parcels}
            forecasts={forecasts}
            scans={scans}
            pendingScans={pendingScans}
            onOpenApiKeyModal={() => setShowApiKeyModal(true)}
            onSaveGeminiKey={async (key) => {
              const res = await saveGeminiApiKey(key);
              setGeminiConfigured(res.geminiConfigured);
              await refreshBackendStatus();
            }}
            onPredictLeaf={async (file, opts) => {
              const res = await predictLeafOrQueue(file, opts);
              await loadAll();
              return res;
            }}
            onAskPlant={async (payload) => {
              const res = await askPlantOnlineOrOffline(payload);
              await loadAll();
              return res;
            }}
            onAddTreatmentTask={async (scan, mode) => {
              await addTreatmentTaskFromScan(scan, mode);
              await loadAll();
            }}
          />
        )}

        {tab === "fertilizers" && <FertilizerHubView lang={lang} recipes={recipes} crops={crops} />}
      </main>

      {/* Mobile Bottom Sticky Navigation (4 Clean Tabs) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t-2 border-slate-200 bg-white/95 backdrop-blur md:hidden no-print">
        <div className="grid grid-cols-4">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center py-3 text-xs font-extrabold ${
                tab === item.id ? "text-canopy bg-green-50" : "text-slate-600"
              }`}
            >
              {item.icon}
              <span className="mt-1 truncate max-w-[82px]">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
      <ApiKeyModal
        open={showApiKeyModal}
        lang={lang}
        geminiConfigured={geminiConfigured}
        onClose={() => setShowApiKeyModal(false)}
        onSaveKey={async (key) => {
          const res = await saveGeminiApiKey(key);
          setGeminiConfigured(res.geminiConfigured);
          await refreshBackendStatus();
        }}
      />
    </div>
  );
}

export default App;
