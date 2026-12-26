import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  CloudRain,
  Columns2,
  Download,
  Droplets,
  Eye,
  PlusCircle,
  Printer,
  ShieldCheck,
  Sparkles,
  Sprout,
  Sun,
  Thermometer,
  Trees,
  X,
} from "lucide-react";
import cropClimateProfilesData from "../data/cropClimateProfiles.json";
import cropTimelinesData from "../data/cropTimelines.json";
import { CropProfile, DailyTask, DiseaseRiskForecast, Lang } from "../types";
import {
  CropCategoryIllustration,
  TimelineStep,
  VisualStepCard,
  computeScaledDoseSummary,
  getCropVisualCategory,
  resolveStepImageUrl,
} from "./VisualStepCard";

const StepRowThumbnail: React.FC<{ step: TimelineStep; cropSlug: string }> = ({
  step,
  cropSlug,
}) => {
  const url = resolveStepImageUrl(step, cropSlug);
  const [err, setErr] = useState(false);

  useEffect(() => {
    setErr(false);
  }, [url]);

  if (err) {
    return (
      <CropCategoryIllustration
        category={getCropVisualCategory(step.cropId || cropSlug)}
        className="h-9 w-12 rounded-md border border-green-300 bg-white shrink-0"
      />
    );
  }

  return (
    <img
      key={url}
      src={url}
      alt={step.title}
      onError={() => setErr(true)}
      className="h-9 w-12 rounded-md object-cover border border-green-300 bg-white shrink-0"
    />
  );
};

interface BarrierPlan {
  recommended_crops: string;
  recommended_crops_te: string;
  sow_days_before: number;
  relative_to: "transplanting" | "sowing" | string;
  das_row: number;
  row_spacing_guide: string;
  row_spacing_guide_te: string;
  why_protects: string;
  why_protects_te: string;
  dose_text: string;
}

interface CropTimelineEntry {
  crop_slug: string;
  crop_name: string;
  crop_name_te: string;
  default_scale_unit: "trays" | "gunta";
  default_scale_value: number;
  paired_steps: number[];
  barrier_plan?: BarrierPlan;
  steps: TimelineStep[];
}

interface CropClimateProfile {
  crop_slug: string;
  preferredSeason: string;
  preferredSeason_te: string;
  weatherType: string;
  weatherBadge: string;
  sowingMonthsTelangana: string;
  idealMonths: number[];
  floweringTempC: {
    min: number;
    max: number;
    label: string;
    label_te: string;
  };
  idealSoil: string;
  idealSoil_te: string;
  soilPH: string;
  drainageReq: string;
  soilConditionTip: string;
  soilConditionTip_te: string;
  wateringNursery: { summer: string; winter: string; summer_te: string; winter_te: string };
  wateringVegetative: { summer: string; winter: string; summer_te: string; winter_te: string };
  wateringFlowering: { summer: string; winter: string; summer_te: string; winter_te: string };
}

interface SeasonPlannerViewProps {
  lang: Lang;
  crops: CropProfile[];
  tasks: DailyTask[];
  forecasts?: DiseaseRiskForecast[];
  onTogglePlannerStep: (params: {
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
  }) => Promise<void>;
}

const TIMELINES = cropTimelinesData as Record<string, CropTimelineEntry>;
const CLIMATE_PROFILES = cropClimateProfilesData as Record<string, CropClimateProfile>;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function addDays(baseIso: string, days: number): Date {
  const d = new Date(baseIso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d;
}

function formatShortDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatApproxRange(baseIso: string, startDas: number, endDas: number): string {
  const d1 = addDays(baseIso, startDas);
  if (startDas === endDas) return formatShortDate(d1);
  const d2 = addDays(baseIso, endDas);
  if (d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()) {
    return `${d1.getDate()}–${d2.getDate()} ${MONTHS[d1.getMonth()]} ${d1.getFullYear()}`;
  }
  return `${d1.getDate()} ${MONTHS[d1.getMonth()]} – ${d2.getDate()} ${MONTHS[d2.getMonth()]} ${d2.getFullYear()}`;
}

export const SeasonPlannerView: React.FC<SeasonPlannerViewProps> = ({
  lang,
  crops,
  tasks,
  forecasts = [],
  onTogglePlannerStep,
}) => {
  const [selectedSlug, setSelectedSlug] = useState<string>("green-chilli");
  const [sowingDate, setSowingDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [scaleUnit, setScaleUnit] = useState<"trays" | "gunta">("trays");
  const [scaleValue, setScaleValue] = useState<number>(21);
  const [treatmentMode, setTreatmentMode] = useState<"balanced" | "organic">("balanced");
  const [activeCardStep, setActiveCardStep] = useState<TimelineStep | null>(null);
  const [showPairedView, setShowPairedView] = useState<boolean>(false);
  const [conditionsOpen, setConditionsOpen] = useState<boolean>(true);
  const [wateringSeason, setWateringSeason] = useState<"summer" | "winter">(() => {
    const m = new Date().getMonth() + 1;
    return m >= 3 && m <= 6 ? "summer" : "winter";
  });
  const [localChecked, setLocalChecked] = useState<Record<string, boolean>>({});
  const [barrierAdded, setBarrierAdded] = useState<Record<string, boolean>>({});

  const timeline = TIMELINES[selectedSlug] || TIMELINES["green-chilli"];
  const climateProfile = CLIMATE_PROFILES[selectedSlug] || CLIMATE_PROFILES["green-chilli"];
  const cropProfile = crops.find((c) => c.slug === selectedSlug);
  const isNurseryCrop = cropProfile?.planting_method === "Nursery Pro-Tray";
  const barrier = timeline.barrier_plan;

  const todayForecast = forecasts[0];
  const rainNext48h = useMemo(() => {
    return forecasts.slice(0, 2).reduce((acc, f) => acc + (f.rain_mm || 0), 0);
  }, [forecasts]);

  const sowingSeasonAssessment = useMemo(() => {
    const d = new Date(sowingDate + "T00:00:00");
    const monthNum = d.getMonth() + 1; // 1-12
    const monthName = MONTHS[d.getMonth()];
    const isIdeal = climateProfile.idealMonths.includes(monthNum);
    let tipEn = "";
    let tipTe = "";
    if (!isIdeal) {
      if (monthNum >= 3 && monthNum <= 5) {
        tipEn =
          "Summer heat alert (Mar–May): use 50% green shade net & evening watering to prevent flower drop.";
        tipTe =
          "వేసవి వేడి హెచ్చరిక: పూత రాలకుండా 50% షేడ్ నెట్ మరియు సాయంత్రం నీరు ఉపయోగించండి.";
      } else if (monthNum >= 6 && monthNum <= 10) {
        tipEn =
          "Monsoon alert (Jun–Oct): raise beds 20 cm with clear furrows & Trichoderma drench to prevent root rot.";
        tipTe =
          "వర్షాకాల హెచ్చరిక: వేరు కుళ్ళు నివారణకు 20 సెం.మీ ఎత్తు బెడ్లు మరియు ట్రైకోడెర్మా డ్రెంచ్ చేయండి.";
      } else {
        tipEn =
          "Cool Rabi transition: irrigate in mid-morning and use mulch to keep root zone warm.";
        tipTe =
          "చలికాలం జాగ్రత్త: ఉదయం ఎండ వచ్చాక నీరు పెట్టి, మల్చింగ్ వేయండి.";
      }
    }
    return { isIdeal, monthName, tipEn, tipTe };
  }, [sowingDate, climateProfile]);

  const floweringStatus = useMemo(() => {
    if (!todayForecast) {
      return {
        status: "unknown" as const,
        badgeEn: "Check Live Forecast",
        badgeTe: "వాతావరణం చూడండి",
        tone: "bg-slate-100 text-slate-800 border-slate-300",
      };
    }
    const tmax = todayForecast.temp_max_c;
    if (tmax > climateProfile.floweringTempC.max) {
      return {
        status: "hot" as const,
        badgeEn: `Too Hot (${tmax}°C) — blossom drop risk`,
        badgeTe: `అధిక వేడి (${tmax}°C) — పూత రాలే ప్రమాదం`,
        tone: "bg-rose-100 text-rose-900 border-rose-300",
      };
    }
    if (tmax < climateProfile.floweringTempC.min) {
      return {
        status: "cool" as const,
        badgeEn: `Too Cold (${tmax}°C) — slow fruit set`,
        badgeTe: `చలి ఎక్కువ (${tmax}°C) — కాయ కట్టడం నెమ్మది`,
        tone: "bg-sky-100 text-sky-900 border-sky-300",
      };
    }
    return {
      status: "optimal" as const,
      badgeEn: `Optimal (${tmax}°C today)`,
      badgeTe: `అనుకూలం (నేడు ${tmax}°C)`,
      tone: "bg-emerald-100 text-emerald-900 border-emerald-300",
    };
  }, [todayForecast, climateProfile]);

  const handleCropChange = (slug: string) => {
    setSelectedSlug(slug);
    const tl = TIMELINES[slug];
    if (tl) {
      setScaleUnit(tl.default_scale_unit);
      setScaleValue(tl.default_scale_value);
    }
    setActiveCardStep(null);
  };

  // Auto-calculate exact Barrier Crop Target Date backward from transplanting (for nursery crops) or sowing (for direct crops)
  const barrierTargetInfo = useMemo(() => {
    if (!barrier) return null;
    const txDays = cropProfile?.days_to_transplant ?? 0;
    const refOffset = barrier.relative_to === "transplanting" && txDays > 0 ? txDays : 0;
    const targetDas = refOffset - barrier.sow_days_before;
    const targetDate = addDays(sowingDate, targetDas);
    const preSowingBorderDate = addDays(sowingDate, barrier.das_row);
    return {
      targetDas,
      targetDateFormatted: formatShortDate(targetDate),
      targetDateIso: targetDate.toISOString().slice(0, 10),
      preSowingBorderFormatted: formatShortDate(preSowingBorderDate),
    };
  }, [barrier, cropProfile, sowingDate]);

  const pairedCards = useMemo(() => {
    const nums = timeline.paired_steps || [];
    return nums
      .map((n) => timeline.steps.find((s) => s.step_number === n))
      .filter((x): x is TimelineStep => Boolean(x));
  }, [timeline]);

  const stepClientId = (stepNum: number) =>
    `planner-${selectedSlug}-${sowingDate}-step-${stepNum}`;

  const barrierTaskClientId = `barrier-${selectedSlug}-${sowingDate}`;

  const isBarrierTaskAlreadyAdded =
    Boolean(barrierAdded[barrierTaskClientId]) ||
    tasks.some((tk) => tk.client_id === barrierTaskClientId);

  const isStepCompleted = (stepNum: number): boolean => {
    const cid = stepClientId(stepNum);
    if (cid in localChecked) return localChecked[cid];
    const matched = tasks.find((t) => t.client_id === cid);
    return Boolean(matched?.completed);
  };

  const handleCheckStep = async (step: TimelineStep) => {
    const cid = stepClientId(step.step_number);
    const nextVal = !isStepCompleted(step.step_number);
    setLocalChecked((prev) => ({ ...prev, [cid]: nextVal }));

    const dose = treatmentMode === "organic" ? step.dose_organic : step.dose_balanced;
    const scaled = computeScaledDoseSummary(dose, scaleUnit, scaleValue);
    const targetIso = addDays(sowingDate, step.das_start).toISOString().slice(0, 10);

    await onTogglePlannerStep({
      clientId: cid,
      title: `[${timeline.crop_name}] ${step.title} (${scaled.scaledText})`,
      titleTe: `[${timeline.crop_name_te}] ${step.title_te}`,
      description: `${step.action} Dose: ${dose.per_liter_or_unit} → ${scaled.batchPhrase}. Prevents: ${dose.prevents}.`,
      taskDate: targetIso,
      cropSlug: selectedSlug,
      cropName: timeline.crop_name,
      stepKey: step.stepKey || "",
      das: step.dasRange || `Day ${step.das_start}`,
      parcelName: `${scaleValue} ${scaleUnit === "trays" ? "104-cavity pro-trays" : "Guntas"}`,
      scaleUnit: scaleUnit === "trays" ? "trays" : "guntas",
      scaleValue,
      stageNumber: step.is_pre_sowing ? 1 : 2,
      priorityTag: step.is_barrier_step ? "urgent_disease" : step.is_pre_sowing ? "land_prep" : "feeding",
      completed: nextVal,
    });
  };

  const handleAddBarrierToTasks = async () => {
    if (!barrier || !barrierTargetInfo) return;
    setBarrierAdded((prev) => ({ ...prev, [barrierTaskClientId]: true }));
    const barrierStep = timeline.steps.find((s) => s.is_barrier_step);
    await onTogglePlannerStep({
      clientId: barrierTaskClientId,
      title: `[Barrier Crop] Sow ${barrier.recommended_crops} for ${timeline.crop_name}`,
      titleTe: `[రక్షణ పంట] ${timeline.crop_name_te} కోసం ${barrier.recommended_crops_te} విత్తండి`,
      description: `${barrier.row_spacing_guide} ${barrier.why_protects} Target date: ${barrierTargetInfo.targetDateFormatted}.`,
      taskDate: barrierTargetInfo.targetDateIso,
      cropSlug: selectedSlug,
      cropName: timeline.crop_name,
      stepKey: barrierStep?.stepKey || "",
      das: barrierStep?.dasRange || `Day ${barrier.das_row}`,
      parcelName: `${scaleValue} ${scaleUnit === "trays" ? "104-cavity pro-trays" : "Guntas"} border`,
      scaleUnit: scaleUnit === "trays" ? "trays" : "guntas",
      scaleValue,
      stageNumber: 1,
      priorityTag: "land_prep",
      completed: false,
    });
  };

  const handleExportCsv = () => {
    const rows = [
      ["Crop", "Step", "DAS", "Approx Date", "Stage", "Treatment Mode", "Action", "Scaled Dose", "Prevents", "Status"],
    ];
    for (const s of timeline.steps) {
      const dose = treatmentMode === "organic" ? s.dose_organic : s.dose_balanced;
      const scaled = computeScaledDoseSummary(dose, scaleUnit, scaleValue);
      rows.push([
        timeline.crop_name,
        String(s.step_number),
        s.das_start === s.das_end ? `Day ${s.das_start}` : `Days ${s.das_start} to ${s.das_end}`,
        formatApproxRange(sowingDate, s.das_start, s.das_end),
        s.stage,
        treatmentMode,
        s.action.replace(/"/g, "'"),
        `${dose.per_liter_or_unit} (${scaled.scaledText})`.replace(/"/g, "'"),
        dose.prevents.replace(/"/g, "'"),
        isStepCompleted(s.step_number) ? "Completed" : "Scheduled",
      ]);
    }
    const csv = rows.map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedSlug}_season_guide_${sowingDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {/* 1. Simple Outdoor-Readable User Input Bar */}
      <div className="rounded-2xl border-2 border-canopy/30 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
              <Calendar className="h-6 w-6 text-canopy" />
              {lang === "te"
                ? "సీజన్ గైడ్ & సరిహద్దు పంట ప్లానర్"
                : "Season Guide & Visual Step-by-Step Planner"}
            </h2>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">
              {lang === "te"
                ? "సరిహద్దు పంట, భూమి తయారీ (రోజు -20 నుండి) మరియు పూర్తి పంట మోతాదులు ఒకే పట్టికలో"
                : "One simple step-by-step schedule from Barrier Crop & Soil Prep (Day -20) through Harvest"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 no-print">
            <button
              type="button"
              onClick={() => setShowPairedView((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-100"
            >
              <Columns2 className="h-4 w-4 text-canopy" />
              {showPairedView ? "Hide Paired Cards" : "Show Paired Cards"}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-3.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-canopy" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-canopy px-3.5 text-xs font-extrabold text-white hover:bg-leaf"
            >
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              {lang === "te" ? `1. పంటను ఎంచుకోండి (${crops.length} పంటలు)` : `1. Select Crop (${crops.length} Crops)`}
            </label>
            <select
              value={selectedSlug}
              onChange={(e) => handleCropChange(e.target.value)}
              className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-extrabold text-slate-900"
            >
              {crops.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {lang === "te" ? `${c.name_te} (${c.name})` : `${c.name} (${c.planting_method})`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              {lang === "te" ? "2. విత్తే తేదీ (రోజు 0)" : "2. Sowing / Start Date (Day 0)"}
            </label>
            <input
              type="date"
              value={sowingDate}
              onChange={(e) => setSowingDate(e.target.value)}
              className="w-full min-h-[48px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-extrabold"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              {lang === "te" ? "3. పరిమాణం (ట్రేలు / గుంటలు)" : "3. Scale (104-Trays or Guntas)"}
            </label>
            <div className="flex gap-2">
              <select
                value={scaleUnit}
                onChange={(e) => setScaleUnit(e.target.value as "trays" | "gunta")}
                className="min-h-[48px] rounded-xl border-2 border-slate-300 bg-slate-50 px-2.5 text-xs font-extrabold"
              >
                {isNurseryCrop && <option value="trays">104-Trays</option>}
                <option value="gunta">Guntas</option>
              </select>
              <input
                type="number"
                min={1}
                max={200}
                value={scaleValue}
                onChange={(e) => setScaleValue(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[48px] rounded-xl border-2 border-canopy/50 bg-white px-3 text-base font-black text-canopy"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-600 mb-1">
              {lang === "te" ? "4. చికిత్స విధానం" : "4. Treatment Mode"}
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border-2 border-slate-200 bg-slate-100 p-1 min-h-[48px]">
              <button
                type="button"
                onClick={() => setTreatmentMode("balanced")}
                className={`rounded-lg text-xs font-extrabold transition ${
                  treatmentMode === "balanced" ? "bg-blue-700 text-white shadow" : "text-slate-700"
                }`}
              >
                Balanced
              </button>
              <button
                type="button"
                onClick={() => setTreatmentMode("organic")}
                className={`rounded-lg text-xs font-extrabold transition ${
                  treatmentMode === "organic" ? "bg-canopy text-white shadow" : "text-slate-700"
                }`}
              >
                Pure Organic
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Prominent Color-Coded Barrier / Border Crop Plan Card */}
      {barrier && barrierTargetInfo && (
        <section
          data-testid="barrier-crop-card"
          className="rounded-2xl border-2 border-emerald-500 bg-gradient-to-br from-emerald-50 via-white to-amber-50 p-5 shadow-md space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3 py-1 text-xs font-black uppercase tracking-wide text-white">
                <Trees className="h-4 w-4" />
                {lang === "te" ? "సరిహద్దు / రక్షణ పంట ప్రణాళిక" : "Barrier / Border Crop Protection Plan"}
              </div>
              <h3 className="text-xl font-black text-slate-900 pt-1">
                {lang === "te" ? barrier.recommended_crops_te : barrier.recommended_crops}
              </h3>
            </div>

            <button
              type="button"
              onClick={handleAddBarrierToTasks}
              disabled={isBarrierTaskAlreadyAdded}
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-5 text-sm font-extrabold shadow-sm transition ${
                isBarrierTaskAlreadyAdded
                  ? "bg-green-100 text-green-900 border-2 border-green-400"
                  : "bg-canopy text-white hover:bg-leaf"
              }`}
            >
              {isBarrierTaskAlreadyAdded ? (
                <Check className="h-5 w-5" />
              ) : (
                <PlusCircle className="h-5 w-5" />
              )}
              {isBarrierTaskAlreadyAdded
                ? lang === "te"
                  ? "ఈరోజు పనుల్లో చేర్చబడింది"
                  : "Added to Today's Tasks"
                : lang === "te"
                ? "సరిహద్దు పంట విత్తడాన్ని పనుల్లో చేర్చు"
                : "Add Barrier Crop Sowing to Today's Tasks"}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5">
              <div className="text-xs font-extrabold uppercase text-amber-900">
                {lang === "te" ? "ఎప్పుడు విత్తాలి?" : "Sow Before Main Crop"}
              </div>
              <div className="mt-1 text-base font-black text-slate-900">
                Sow {barrier.sow_days_before} days before {barrier.relative_to}
              </div>
              <div className="mt-1 inline-block rounded-lg bg-white px-2.5 py-1 text-sm font-black text-canopy border border-amber-300">
                Target Date: {barrierTargetInfo.targetDateFormatted}
              </div>
            </div>

            <div className="rounded-xl border-2 border-emerald-200 bg-white p-3.5">
              <div className="text-xs font-extrabold uppercase text-emerald-900">
                {lang === "te" ? "వరుసలు & దూరం" : "Row & Spacing Guide"}
              </div>
              <p className="mt-1 text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                {lang === "te" ? barrier.row_spacing_guide_te : barrier.row_spacing_guide}
              </p>
            </div>

            <div className="rounded-xl border-2 border-sky-200 bg-sky-50/70 p-3.5">
              <div className="text-xs font-extrabold uppercase text-sky-900 flex items-center gap-1">
                <ShieldCheck className="h-4 w-4" />
                {lang === "te" ? "ఎందుకు రక్షిస్తుంది?" : "Why It Protects the Crop"}
              </div>
              <p className="mt-1 text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                {lang === "te" ? barrier.why_protects_te : barrier.why_protects}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 2B. Season, Weather, Soil & Watering Guide ("Best Conditions" — Peddapalli / Dhulikatta, Telangana) */}
      <section className="rounded-2xl border-2 border-sky-300 bg-white shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setConditionsOpen((v) => !v)}
          className="w-full flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-sky-50 via-emerald-50 to-amber-50 px-5 py-3.5 text-left"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Sun className="h-5 w-5 text-amber-600 shrink-0" />
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                {lang === "te"
                  ? `${timeline.crop_name_te} — ఉత్తమ వాతావరణం, నేల & నీటి గైడ్ (పెద్దపల్లి / ధూళికట్ట)`
                  : `Best Conditions: ${timeline.crop_name} (Peddapalli / Dhulikatta, Telangana)`}
              </h3>
              <p className="text-xs font-bold text-slate-600">
                {lang === "te"
                  ? "ఖరీఫ్: జూన్–అక్టో · రబీ: నవ–ఫిబ్ర · వేసవి: మార్చి–మే"
                  : "Kharif: Jun–Oct · Rabi: Nov–Feb · Summer/Zaid: Mar–May · Borewell Irrigated"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Best Time to Sow This Crop? Indicator */}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-black ${
                sowingSeasonAssessment.isIdeal
                  ? "border-emerald-400 bg-emerald-100 text-emerald-900"
                  : "border-amber-400 bg-amber-100 text-amber-900"
              }`}
            >
              {sowingSeasonAssessment.isIdeal ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {sowingSeasonAssessment.isIdeal
                ? lang === "te"
                  ? `అనుకూల సీజన్ (${sowingSeasonAssessment.monthName})`
                  : `Ideal Season (${sowingSeasonAssessment.monthName})`
                : lang === "te"
                ? `అన్‌సీజన్ హెచ్చరిక (${sowingSeasonAssessment.monthName})`
                : `Off-Season Alert (${sowingSeasonAssessment.monthName})`}
            </span>
            {conditionsOpen ? (
              <ChevronUp className="h-5 w-5 text-slate-700" />
            ) : (
              <ChevronDown className="h-5 w-5 text-slate-700" />
            )}
          </div>
        </button>

        {conditionsOpen && (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Best Time to Sow Banner */}
            <div
              className={`rounded-xl border-2 px-4 py-3 text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-2 ${
                sowingSeasonAssessment.isIdeal
                  ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                  : "border-amber-300 bg-amber-50 text-amber-950"
              }`}
            >
              <div>
                <span className="font-black uppercase text-xs mr-2">
                  {lang === "te" ? "విత్తడానికి సరైన సమయమా?:" : "Best Time to Sow This Crop?:"}
                </span>
                {sowingSeasonAssessment.isIdeal ? (
                  <span>
                    {lang === "te"
                      ? `మీరు ఎంచుకున్న ${sowingSeasonAssessment.monthName} నెల తెలంగాణ (${climateProfile.sowingMonthsTelangana}) ప్రకారం అనుకూల సమయం.`
                      : `Your picked date (${sowingSeasonAssessment.monthName}) matches ideal Telangana sowing window (${climateProfile.sowingMonthsTelangana}).`}
                  </span>
                ) : (
                  <span>
                    {lang === "te" ? sowingSeasonAssessment.tipTe : sowingSeasonAssessment.tipEn}
                  </span>
                )}
              </div>
              {rainNext48h >= 3 && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-sky-100 border border-sky-300 px-2.5 py-1 text-xs font-black text-sky-950">
                  <CloudRain className="h-4 w-4 text-sky-700" />
                  {lang === "te"
                    ? `రాబోయే 48గం వర్షం (${rainNext48h.toFixed(1)}mm) — నీరు ఆపండి`
                    : `Open-Meteo Rain Alert: ${rainNext48h.toFixed(1)}mm in 48h — Skip Irrigation`}
                </span>
              )}
            </div>

            {/* 4-Part Summary Grid */}
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {/* Part 1: Best Season & Weather Preference */}
              <div className="rounded-xl border-2 border-amber-200 bg-amber-50/60 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase text-amber-900 flex items-center gap-1">
                    <Sun className="h-4 w-4 text-amber-600" />
                    {lang === "te" ? "1. సీజన్ & వాతావరణం" : "1. Best Season & Weather"}
                  </span>
                  <span className="rounded-full bg-white border border-amber-300 px-2 py-0.5 text-[11px] font-black text-amber-900">
                    {climateProfile.weatherBadge}
                  </span>
                </div>
                <p className="text-sm font-black text-slate-900">
                  {lang === "te" ? climateProfile.preferredSeason_te : climateProfile.preferredSeason}
                </p>
                <p className="text-xs font-semibold text-slate-700">
                  <span className="font-extrabold">Telangana:</span> {climateProfile.sowingMonthsTelangana}
                </p>
              </div>

              {/* Part 2: Ideal Flowering Atmosphere */}
              <div className="rounded-xl border-2 border-rose-200 bg-rose-50/50 p-3.5 space-y-1.5">
                <div className="text-xs font-black uppercase text-rose-900 flex items-center gap-1">
                  <Thermometer className="h-4 w-4 text-rose-600" />
                  {lang === "te" ? "2. పూత వాతావరణం" : "2. Flowering Atmosphere"}
                </div>
                <div className="text-sm font-black text-slate-900">
                  {lang === "te"
                    ? `ఆదర్శ ఉష్ణోగ్రత: ${climateProfile.floweringTempC.label_te}`
                    : `Ideal Range: ${climateProfile.floweringTempC.label}`}
                </div>
                <div
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-black ${floweringStatus.tone}`}
                >
                  {lang === "te" ? floweringStatus.badgeTe : floweringStatus.badgeEn}
                </div>
                {todayForecast && (
                  <p className="text-[11px] font-semibold text-slate-600">
                    Open-Meteo ({todayForecast.location_name}): {todayForecast.temp_min_c}°C –{" "}
                    {todayForecast.temp_max_c}°C · {todayForecast.humidity_pct}% RH
                  </p>
                )}
              </div>

              {/* Part 3: Best Soil Type & Preparation */}
              <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/50 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase text-emerald-900 flex items-center gap-1">
                    <Sprout className="h-4 w-4 text-emerald-700" />
                    {lang === "te" ? "3. నేల & pH" : "3. Best Soil & Prep"}
                  </span>
                  <span className="rounded-full bg-white border border-emerald-300 px-2 py-0.5 text-[11px] font-black text-emerald-900">
                    pH {climateProfile.soilPH}
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                  {lang === "te" ? climateProfile.idealSoil_te : climateProfile.idealSoil}
                </p>
                <p className="text-xs font-semibold text-slate-700 leading-snug">
                  {lang === "te" ? climateProfile.soilConditionTip_te : climateProfile.soilConditionTip}
                </p>
              </div>

              {/* Part 4: Watering Frequency Guide */}
              <div className="rounded-xl border-2 border-sky-200 bg-sky-50/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-black uppercase text-sky-900 flex items-center gap-1">
                    <Droplets className="h-4 w-4 text-sky-600" />
                    {lang === "te" ? "4. నీటి తడి గైడ్" : "4. Watering Guide"}
                  </span>
                  <div className="inline-flex rounded-lg border border-sky-300 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setWateringSeason("summer")}
                      className={`rounded px-2 py-0.5 text-[11px] font-black ${
                        wateringSeason === "summer"
                          ? "bg-amber-500 text-white"
                          : "text-slate-600"
                      }`}
                    >
                      {lang === "te" ? "వేసవి" : "Summer"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWateringSeason("winter")}
                      className={`rounded px-2 py-0.5 text-[11px] font-black ${
                        wateringSeason === "winter"
                          ? "bg-sky-600 text-white"
                          : "text-slate-600"
                      }`}
                    >
                      {lang === "te" ? "చలి" : "Winter"}
                    </button>
                  </div>
                </div>
                <ul className="space-y-1 text-xs font-semibold text-slate-800">
                  <li>
                    <span className="font-black text-sky-950">Nursery/Seedling:</span>{" "}
                    {lang === "te"
                      ? climateProfile.wateringNursery[
                          wateringSeason === "summer" ? "summer_te" : "winter_te"
                        ]
                      : climateProfile.wateringNursery[wateringSeason]}
                  </li>
                  <li>
                    <span className="font-black text-sky-950">Vegetative:</span>{" "}
                    {lang === "te"
                      ? climateProfile.wateringVegetative[
                          wateringSeason === "summer" ? "summer_te" : "winter_te"
                        ]
                      : climateProfile.wateringVegetative[wateringSeason]}
                  </li>
                  <li>
                    <span className="font-black text-sky-950">Flowering:</span>{" "}
                    {lang === "te"
                      ? climateProfile.wateringFlowering[
                          wateringSeason === "summer" ? "summer_te" : "winter_te"
                        ]
                      : climateProfile.wateringFlowering[wateringSeason]}
                  </li>
                </ul>
                <p className="text-[11px] font-bold text-sky-900">
                  {lang === "te"
                    ? "చిట్కా: ఉదయం 6–9 గం మధ్య మాత్రమే నీరు పెట్టండి."
                    : "Tip: Irrigate early morning (6–9 AM) to prevent root-rot & fungus."}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Optional Paired Visual Cards */}
      {showPairedView && pairedCards.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-canopy" />
            {lang === "te"
              ? "ప్రధాన జంట దశల దృశ్య కార్డులు"
              : "Key Paired Field Visual Cards (Side-by-Side Comparison)"}
          </h3>
          <div className="grid gap-5 md:grid-cols-2">
            {pairedCards.map((st) => (
              <VisualStepCard
                key={`${timeline.crop_slug}-${st.step_number}`}
                lang={lang}
                step={st}
                cropSlug={timeline.crop_slug}
                cropName={lang === "te" ? timeline.crop_name_te : timeline.crop_name}
                treatmentMode={treatmentMode}
                scaleUnit={scaleUnit}
                scaleValue={scaleValue}
                formattedDate={formatApproxRange(sowingDate, st.das_start, st.das_end)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Expanded Visual Card Modal / Drawer when clicking any row's Show Visual Card */}
      {activeCardStep && (
        <div className="rounded-2xl border-2 border-canopy bg-emerald-50/60 p-4 shadow-lg space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-canopy">
              {lang === "te" ? timeline.crop_name_te : timeline.crop_name} · Step{" "}
              {activeCardStep.step_number} Visual Instruction Card
            </span>
            <button
              type="button"
              onClick={() => setActiveCardStep(null)}
              className="rounded-xl bg-white p-1.5 text-slate-700 border border-slate-300"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="max-w-2xl mx-auto">
            <VisualStepCard
              key={`${timeline.crop_slug}-modal-${activeCardStep.step_number}`}
              lang={lang}
              step={activeCardStep}
              cropSlug={timeline.crop_slug}
              cropName={lang === "te" ? timeline.crop_name_te : timeline.crop_name}
              treatmentMode={treatmentMode}
              scaleUnit={scaleUnit}
              scaleValue={scaleValue}
              formattedDate={formatApproxRange(sowingDate, activeCardStep.das_start, activeCardStep.das_end)}
            />
          </div>
        </div>
      )}

      {/* 3. Unified Single Step-by-Step Timeline Table (Negative DAS Barrier & Soil Prep -> Day 0 -> Harvest) */}
      <section className="rounded-2xl border-2 border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="bg-green-50 px-4 py-3.5 border-b border-green-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-black text-canopy flex items-center gap-2">
            <Sprout className="h-5 w-5" />
            {lang === "te"
              ? `${timeline.crop_name_te} పూర్తి షెడ్యూల్ (సరిహద్దు పంట & భూమి తయారీ నుండి కోత వరకు)`
              : `${timeline.crop_name} Complete Step-by-Step Schedule (Barrier Crop & Soil Prep → Harvest)`}
          </h3>
          <span className="text-xs font-bold text-slate-700">
            Scaled to: {scaleValue} {scaleUnit === "trays" ? "104-cavity pro-trays" : "Guntas"} ·{" "}
            {treatmentMode === "balanced" ? "Balanced Mode" : "Pure Organic Mode"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-extrabold uppercase text-slate-600">
                <th className="py-3 px-3">DAS</th>
                <th className="py-3 px-3">Approx. Date</th>
                <th className="py-3 px-3">Stage</th>
                <th className="py-3 px-3">What to Do &amp; Exact Dose (Scaled to My Input)</th>
                <th className="py-3 px-3">Visual Guide</th>
                <th className="py-3 px-3">Status / Alert</th>
              </tr>
            </thead>
            <tbody>
              {timeline.steps.map((step) => {
                const dose = treatmentMode === "organic" ? step.dose_organic : step.dose_balanced;
                const scaled = computeScaledDoseSummary(dose, scaleUnit, scaleValue);
                const dateStr = formatApproxRange(sowingDate, step.das_start, step.das_end);
                const targetIso = addDays(sowingDate, step.das_start).toISOString().slice(0, 10);
                const diffDays = Math.round(
                  (new Date(targetIso + "T00:00:00").getTime() - new Date(todayIso + "T00:00:00").getTime()) /
                    86400000
                );
                const checked = isStepCompleted(step.step_number);

                return (
                  <tr
                    key={`${timeline.crop_slug}-${step.step_number}`}
                    className={`border-b border-slate-200 transition ${
                      checked
                        ? "bg-green-50/70"
                        : step.is_barrier_step
                        ? "bg-emerald-50/60"
                        : step.is_pre_sowing
                        ? "bg-amber-50/40"
                        : "bg-white"
                    }`}
                  >
                    <td className="py-3.5 px-3 font-black text-slate-900 whitespace-nowrap">
                      {step.das_start === step.das_end
                        ? `Day ${step.das_start}`
                        : `Days ${step.das_start}–${step.das_end}`}
                    </td>
                    <td className="py-3.5 px-3 font-bold text-slate-700 whitespace-nowrap">{dateStr}</td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {step.is_barrier_step ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-1 text-xs font-extrabold text-white">
                          <Trees className="h-3.5 w-3.5" />
                          {lang === "te" ? "రక్షణ / సరిహద్దు పంట" : "Barrier / Trap Crop"}
                        </span>
                      ) : step.is_pre_sowing ? (
                        <span className="inline-block rounded-full bg-amber-200 px-2.5 py-1 text-xs font-extrabold text-amber-950">
                          {lang === "te" && step.stage_te ? step.stage_te : step.stage}
                        </span>
                      ) : (
                        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-800">
                          {lang === "te" && step.stage_te ? step.stage_te : step.stage}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 min-w-[260px]">
                      <div className="font-extrabold text-slate-900 text-sm">
                        {step.step_number}. {lang === "te" && step.title_te ? step.title_te : step.title}
                      </div>
                      {step.warning_badge && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-950">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                          <span>
                            {lang === "te" && step.warning_badge_te
                              ? step.warning_badge_te
                              : step.warning_badge}
                          </span>
                        </div>
                      )}
                      <p className="text-xs text-slate-600 mt-0.5">
                        {lang === "te" && step.action_te ? step.action_te : step.action}
                      </p>
                      <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-extrabold text-canopy">
                        <span>{dose.per_liter_or_unit}</span>
                        {scaled.waterLiters > 0 && (
                          <span className="text-slate-800">→ {scaled.scaledText}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setActiveCardStep(step)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-canopy/30 bg-green-50 px-3 py-1.5 text-xs font-extrabold text-canopy hover:bg-green-100"
                      >
                        <StepRowThumbnail step={step} cropSlug={timeline.crop_slug} />
                        <Eye className="h-4 w-4" />
                        <span>{lang === "te" ? "కార్డ్ చూడు" : "Show Visual Card"}</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex flex-col gap-1.5 items-start">
                        <button
                          type="button"
                          onClick={() => handleCheckStep(step)}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold border ${
                            checked
                              ? "bg-green-600 text-white border-green-700"
                              : "bg-white text-slate-800 border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          {checked ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                          {checked ? (lang === "te" ? "పూర్తయింది" : "Synced Done") : (lang === "te" ? "పూర్తి చేయి" : "Mark Done")}
                        </button>
                        {!checked && diffDays >= 0 && diffDays <= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-950">
                            <Bell className="h-3 w-3" />
                            {diffDays === 0 ? "Due Today!" : `Alert: in ${diffDays * 24}h`}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Print-only Visual Cards Deck */}
      <section className="hidden print:block space-y-4">
        <h3 className="text-lg font-black text-slate-900">Visual Step-by-Step Field Cards</h3>
        <div className="grid grid-cols-2 gap-4">
          {timeline.steps.map((st) => (
            <VisualStepCard
              key={st.step_number}
              lang={lang}
              step={st}
              treatmentMode={treatmentMode}
              scaleUnit={scaleUnit}
              scaleValue={scaleValue}
              formattedDate={formatApproxRange(sowingDate, st.das_start, st.das_end)}
            />
          ))}
        </div>
      </section>
    </div>
  );
};
