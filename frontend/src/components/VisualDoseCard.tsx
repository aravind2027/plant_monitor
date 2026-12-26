import React, { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Batch, CropCycle, DailyTask, FieldParcel, Lang } from "../types";

export interface TimelineDose {
  per_liter_or_unit: string;
  base_water_l_per_tray: number;
  base_water_l_per_gunta: number;
  product_qty_per_base: number;
  product_unit: string;
  product_name: string;
  application: string;
  prevents: string;
}

export interface TimelineStep {
  cropId?: string;
  stepKey?: string;
  step_number: number;
  das_start: number;
  das_end: number;
  dasRange?: string;
  is_pre_sowing: boolean;
  is_barrier_step?: boolean;
  warning_badge?: string;
  warning_badge_te?: string;
  stage: string;
  stage_te: string;
  banner_color: "green" | "blue" | "amber" | "purple" | string;
  bannerColor?: "green" | "blue" | string;
  actionTitle?: string;
  baseUnit?: string;
  doseLabel?: string;
  perUnitRate?: { productGrams?: number; productMl?: number; waterLitres: number };
  method?: string;
  purpose?: string;
  imageUrl?: string;
  title: string;
  title_te: string;
  action: string;
  action_te: string;
  dose_balanced: TimelineDose;
  dose_organic: TimelineDose;
  image_url: string;
}

export interface TimelineEntryLike {
  crop_slug: string;
  crop_name: string;
  crop_name_te: string;
  default_scale_unit: "trays" | "gunta";
  default_scale_value: number;
  steps: TimelineStep[];
}

export type CropVisualCategory =
  | "pro-tray"
  | "direct-ridge"
  | "trellis-vine"
  | "wet-paddy"
  | "leafy-bed";

export function getCropVisualCategory(cropId: string): CropVisualCategory {
  if (cropId === "paddy") return "wet-paddy";
  if (cropId === "corn" || cropId === "cucumber") return "direct-ridge";
  if (["bitter-gourd", "bottle-gourd", "ridge-gourd", "chikkudu"].includes(cropId)) {
    return "trellis-vine";
  }
  if (["amaranthus", "spinach"].includes(cropId)) return "leafy-bed";
  return "pro-tray";
}

export function resolveStepImageUrl(step: TimelineStep, cropSlug?: string): string {
  const cid = step.cropId || cropSlug;
  const sk = step.stepKey;
  if (cid && sk) {
    return `/assets/steps/${cid}/${sk}.png`;
  }
  return step.imageUrl || step.image_url;
}

export function computeScaledDoseSummary(
  dose: TimelineDose,
  scaleUnit: "trays" | "gunta" | "guntas",
  scaleValue: number
): { waterLiters: number; productText: string; scaledText: string; batchPhrase: string } {
  const normUnit = scaleUnit === "trays" ? "trays" : "gunta";
  const waterPerUnit = normUnit === "trays" ? dose.base_water_l_per_tray : dose.base_water_l_per_gunta;
  const rawWater = waterPerUnit * scaleValue;
  const waterLiters =
    rawWater >= 3 ? Math.round(rawWater * 2) / 2 : Math.round(rawWater * 10) / 10;

  if (waterLiters <= 0) {
    if (normUnit === "gunta" && dose.product_qty_per_base > 0) {
      const totalProd = Math.round(dose.product_qty_per_base * scaleValue * 10) / 10;
      const prodUnit = dose.product_unit.split("(")[0].trim();
      const prodStr = `${totalProd} ${prodUnit}`;
      return {
        waterLiters: 0,
        productText: prodStr,
        scaledText: `${prodStr} for ${scaleValue} Guntas`,
        batchPhrase: `Your Plot (${scaleValue} Guntas): ${prodStr}`,
      };
    }
    return {
      waterLiters: 0,
      productText: "",
      scaledText: dose.per_liter_or_unit,
      batchPhrase:
        normUnit === "trays"
          ? `Your Batch (${scaleValue} trays): ${dose.per_liter_or_unit}`
          : `Your Plot (${scaleValue} Guntas): ${dose.per_liter_or_unit}`,
    };
  }

  let prodTotalText = "";
  if (dose.product_qty_per_base > 0) {
    const qty = dose.product_qty_per_base * waterLiters;
    const unitLower = dose.product_unit.toLowerCase();
    if (unitLower.startsWith("g/") || unitLower === "g") {
      prodTotalText = qty >= 1000 ? `${(qty / 1000).toFixed(2)} kg` : `${Math.round(qty)} g`;
    } else if (unitLower.startsWith("ml/") || unitLower === "ml") {
      prodTotalText = qty >= 1000 ? `${(qty / 1000).toFixed(2)} L` : `${Math.round(qty)} ml`;
    } else {
      prodTotalText = `${Math.round(qty * 10) / 10} ${dose.product_unit}`;
    }
    const targetNoun = normUnit === "trays" ? "Your Batch" : "Your Plot";
    return {
      waterLiters,
      productText: prodTotalText,
      scaledText: `${prodTotalText} in ${waterLiters} L water`,
      batchPhrase: `${targetNoun}: ${prodTotalText} in ${waterLiters} L water`,
    };
  }

  const targetNoun = normUnit === "trays" ? "Your Batch" : "Your Plot";
  return {
    waterLiters,
    productText: "",
    scaledText: `${waterLiters} L water`,
    batchPhrase: `${targetNoun}: ${waterLiters} L water (${dose.per_liter_or_unit})`,
  };
}

export function resolveTaskVisualContext(
  task: DailyTask,
  timelines: Record<string, TimelineEntryLike>,
  batches: Batch[],
  parcels: FieldParcel[],
  cropCycles: CropCycle[]
): {
  cropId: string;
  cropName: string;
  cropNameTe: string;
  step: TimelineStep;
  scaleUnit: "trays" | "gunta";
  scaleValue: number;
  dasLabel: string;
  parcelName: string;
} {
  const cy = task.crop_cycle_id ? cropCycles.find((c) => c.id === task.crop_cycle_id) : undefined;
  const batch = task.batch_id ? batches.find((b) => b.id === task.batch_id) : undefined;
  const parcel =
    (task.parcel_id ? parcels.find((p) => p.id === task.parcel_id) : undefined) ||
    (cy ? parcels.find((p) => p.id === cy.parcel_id) : undefined);

  let cropId = task.crop_slug && task.crop_slug !== "all" ? task.crop_slug : cy?.crop_slug || "";
  const titleLow = task.title.toLowerCase();
  if (!cropId) {
    if (titleLow.includes("paddy") || titleLow.includes("rice")) cropId = "paddy";
    else if (titleLow.includes("corn") || titleLow.includes("maize") || titleLow.includes("faw")) cropId = "corn";
    else if (titleLow.includes("cucumber") || titleLow.includes("ridge") || titleLow.includes("mildew")) cropId = "cucumber";
    else if (titleLow.includes("banana")) cropId = "green-chilli";
    else cropId = "green-chilli";
  }

  const tl = timelines[cropId] || timelines["green-chilli"];
  const steps = tl.steps;

  let matched: TimelineStep | undefined;
  if (task.step_key) {
    matched = steps.find((s) => s.stepKey === task.step_key);
  }
  if (!matched) {
    if (titleLow.includes("barrier") || titleLow.includes("bund")) {
      matched = steps.find((s) => s.is_barrier_step);
    } else if (titleLow.includes("puddling")) {
      matched = steps.find((s) => s.stepKey === "land-puddling");
    } else if (titleLow.includes("trichoderma") || titleLow.includes("root-rot") || titleLow.includes("drainage")) {
      matched = steps.find((s) => (s.stepKey || "").includes("trichoderma") || s.stepKey === "drain-water-harvest") || steps.find((s) => s.is_pre_sowing && !s.is_barrier_step);
    } else if (titleLow.includes("banana") || titleLow.includes("ash")) {
      matched = steps.find((s) => (s.stepKey || "").includes("banana") || (s.title || "").toLowerCase().includes("potassium"));
    } else if (titleLow.includes("npk") || titleLow.includes("19:19") || titleLow.includes("vermicompost")) {
      matched = steps.find((s) => (s.stepKey || "").includes("npk") || (s.title || "").toLowerCase().includes("starter"));
    } else if (titleLow.includes("faw") || titleLow.includes("whorl") || titleLow.includes("nimbecidine") || titleLow.includes("neem")) {
      matched = steps.find((s) => (s.stepKey || "").includes("whorl") || (s.stepKey || "").includes("neem") || (s.title || "").toLowerCase().includes("neem"));
    } else if (titleLow.includes("transplant") || titleLow.includes("root dip") || titleLow.includes("hardening")) {
      matched = steps.find((s) => (s.stepKey || "").includes("root-dip") || (s.stepKey || "").includes("transplant"));
    } else if (titleLow.includes("trellis") || titleLow.includes("staking")) {
      matched = steps.find((s) => (s.title || "").toLowerCase().includes("trellis") || (s.title || "").toLowerCase().includes("staking"));
    } else if (titleLow.includes("harvest") || titleLow.includes("picking")) {
      matched = steps[steps.length - 1];
    }
  }
  if (!matched && task.stage_number) {
    if (task.stage_number === 1) matched = steps.find((s) => s.is_pre_sowing && !s.is_barrier_step);
    else if (task.stage_number === 6) matched = steps[steps.length - 1];
  }
  if (!matched) {
    matched = steps.find((s) => !s.is_pre_sowing) || steps[0];
  }

  let scaleUnit: "trays" | "gunta" = tl.default_scale_unit;
  let scaleValue: number = tl.default_scale_value;
  if (task.scale_unit && task.scale_value && task.scale_value > 0) {
    scaleUnit = task.scale_unit === "trays" ? "trays" : "gunta";
    scaleValue = task.scale_value;
  } else if (batch) {
    scaleUnit = "trays";
    scaleValue = batch.tray_count;
  } else if (cy) {
    scaleUnit = "gunta";
    scaleValue = cy.area_guntas;
  } else if (parcel) {
    scaleUnit = "gunta";
    scaleValue = parcel.area_guntas;
  }

  const dasLabel =
    task.das ||
    (cy ? `Day ${cy.das}` : batch ? `Day ${batch.days_since_sowing}` : matched.dasRange || `Day ${matched.das_start}`);

  const parcelName =
    task.parcel_name ||
    parcel?.parcel_name ||
    (batch ? `${batch.batch_code} (${batch.tray_count} trays)` : `${scaleValue} ${scaleUnit === "trays" ? "Trays" : "Guntas"}`);

  return {
    cropId,
    cropName: task.crop_name || tl.crop_name,
    cropNameTe: tl.crop_name_te,
    step: matched,
    scaleUnit,
    scaleValue,
    dasLabel,
    parcelName,
  };
}

export const CropCategoryIllustration: React.FC<{
  category: CropVisualCategory;
  cropLabel?: string;
  className?: string;
}> = ({ category, className = "h-36 w-56" }) => {
  if (category === "wet-paddy") {
    return (
      <svg viewBox="0 0 240 150" className={className} aria-label="Wet Paddy Field illustration">
        <defs>
          <linearGradient id="paddySky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="100%" stopColor="#bae6fd" />
          </linearGradient>
        </defs>
        <rect width="240" height="150" rx="14" fill="url(#paddySky)" />
        <path d="M0 105 L240 105 L240 150 L0 150 Z" fill="#78350f" opacity="0.28" />
        <rect x="8" y="88" width="224" height="52" rx="8" fill="#0284c7" opacity="0.32" />
        <path d="M22 108 Q50 102 78 108 T134 108 T190 108" fill="none" stroke="#0369a1" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M35 124 Q65 118 95 124 T155 124 T215 124" fill="none" stroke="#0ea5e9" strokeWidth="2" strokeLinecap="round" />
        {[45, 95, 145, 195].map((x) => (
          <g key={x}>
            <path d={`M${x} 116 Q${x - 10} 72 ${x - 16} 46`} fill="none" stroke="#15803d" strokeWidth="3.5" strokeLinecap="round" />
            <path d={`M${x} 116 Q${x} 66 ${x + 2} 36`} fill="none" stroke="#16a34a" strokeWidth="3.5" strokeLinecap="round" />
            <path d={`M${x} 116 Q${x + 11} 74 ${x + 17} 48`} fill="none" stroke="#22c55e" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx={x + 2} cy={35} r="4" fill="#eab308" />
          </g>
        ))}
        <rect x="206" y="64" width="14" height="56" rx="3" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
        <line x1="206" y1="88" x2="220" y2="88" stroke="#0284c7" strokeWidth="3" />
      </svg>
    );
  }

  if (category === "direct-ridge") {
    return (
      <svg viewBox="0 0 240 150" className={className} aria-label="Maize / Direct Seed Ridge illustration">
        <rect width="240" height="150" rx="14" fill="#fefce8" />
        <path d="M0 112 Q30 92 60 112 T120 112 T180 112 T240 112 L240 150 L0 150 Z" fill="#78350f" opacity="0.78" />
        <path d="M46 112 Q60 120 74 112" fill="none" stroke="#0284c7" strokeWidth="4" />
        <path d="M166 112 Q180 120 194 112" fill="none" stroke="#0284c7" strokeWidth="4" />
        {[30, 90, 150, 210].map((x) => (
          <g key={x}>
            <line x1={x} y1="102" x2={x} y2="38" stroke="#15803d" strokeWidth="4.5" strokeLinecap="round" />
            <path d={`M${x} 82 Q${x - 20} 68 ${x - 26} 76`} fill="none" stroke="#22c55e" strokeWidth="4" strokeLinecap="round" />
            <path d={`M${x} 66 Q${x + 20} 52 ${x + 26} 60`} fill="none" stroke="#16a34a" strokeWidth="4" strokeLinecap="round" />
            <path d={`M${x} 38 L${x - 6} 26 M${x} 38 L${x + 6} 26 M${x} 38 L${x} 22`} stroke="#eab308" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        ))}
        <circle cx="120" cy="116" r="5" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" />
      </svg>
    );
  }

  if (category === "trellis-vine") {
    return (
      <svg viewBox="0 0 240 150" className={className} aria-label="Trellis Vine illustration">
        <rect width="240" height="150" rx="14" fill="#ecfdf5" />
        <rect x="0" y="116" width="240" height="34" fill="#78350f" opacity="0.68" />
        <line x1="36" y1="24" x2="36" y2="124" stroke="#a16207" strokeWidth="5" strokeLinecap="round" />
        <line x1="204" y1="24" x2="204" y2="124" stroke="#a16207" strokeWidth="5" strokeLinecap="round" />
        <line x1="20" y1="36" x2="220" y2="36" stroke="#ca8a04" strokeWidth="4" strokeLinecap="round" />
        <line x1="24" y1="68" x2="216" y2="68" stroke="#ca8a04" strokeWidth="3" strokeDasharray="6 4" />
        <path d="M55 118 Q65 82 55 56 T85 36 T130 36 T175 36" fill="none" stroke="#15803d" strokeWidth="4" strokeLinecap="round" />
        <path d="M185 118 Q175 84 185 56" fill="none" stroke="#16a34a" strokeWidth="3.5" strokeLinecap="round" />
        {[82, 128, 165].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="58" rx="7" ry="14" fill="#22c55e" stroke="#14532d" strokeWidth="2" />
            <circle cx={x + 12} cy="34" r="4" fill="#facc15" />
          </g>
        ))}
      </svg>
    );
  }

  if (category === "leafy-bed") {
    return (
      <svg viewBox="0 0 240 150" className={className} aria-label="Leafy Raised Bed illustration">
        <rect width="240" height="150" rx="14" fill="#f0fdf4" />
        <path d="M16 102 L224 102 L234 142 L6 142 Z" fill="#57534e" />
        <line x1="20" y1="112" x2="220" y2="112" stroke="#a8a29e" strokeWidth="1.5" strokeDasharray="4 6" />
        {[40, 76, 112, 148, 184].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="86" rx="12" ry="18" fill="#16a34a" />
            <ellipse cx={x - 10} cy="92" rx="9" ry="13" fill="#22c55e" transform={`rotate(-18 ${x - 10} 92)`} />
            <ellipse cx={x + 10} cy="92" rx="9" ry="13" fill="#15803d" transform={`rotate(18 ${x + 10} 92)`} />
          </g>
        ))}
        {[65, 115, 165].map((x) => (
          <path key={x} d={`M${x} 24 Q${x + 6} 34 ${x} 40 Q${x - 6} 34 ${x} 24 Z`} fill="#0ea5e9" />
        ))}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 240 150" className={className} aria-label="104-Cavity Pro-Tray illustration">
      <rect width="240" height="150" rx="14" fill="#f8fafc" />
      <rect x="0" y="0" width="240" height="18" rx="4" fill="#15803d" opacity="0.2" />
      <rect x="22" y="76" width="196" height="54" rx="8" fill="#1e293b" />
      {[42, 80, 118, 156, 194].map((x) => (
        <g key={x}>
          <rect x={x - 14} y="82" width="28" height="16" rx="3" fill="#57534e" />
          <line x1={x} y1="86" x2={x} y2="48" stroke="#16a34a" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx={x - 9} cy="50" rx="9" ry="5" fill="#22c55e" transform={`rotate(-20 ${x - 9} 50)`} />
          <ellipse cx={x + 9} cy="50" rx="9" ry="5" fill="#16a34a" transform={`rotate(20 ${x + 9} 50)`} />
        </g>
      ))}
    </svg>
  );
};

export const StepRowThumbnail: React.FC<{ step: TimelineStep; cropSlug: string }> = ({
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

export interface VisualDoseCardProps {
  lang: Lang;
  step: TimelineStep;
  cropSlug?: string;
  cropName?: string;
  treatmentMode?: "balanced" | "organic";
  scaleUnit: "trays" | "gunta" | "guntas";
  scaleValue: number;
  formattedDate: string;
  timingTag?: string;
  parcelName?: string;
}

export const VisualDoseCard: React.FC<VisualDoseCardProps> = ({
  lang,
  step,
  cropSlug,
  cropName,
  treatmentMode = "balanced",
  scaleUnit,
  scaleValue,
  formattedDate,
  timingTag,
  parcelName,
}) => {
  const effectiveCropId = step.cropId || cropSlug || "green-chilli";
  const resolvedUrl = resolveStepImageUrl(step, effectiveCropId);
  const category = getCropVisualCategory(effectiveCropId);

  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [resolvedUrl]);

  const dose = treatmentMode === "organic" ? step.dose_organic : step.dose_balanced;
  const scaled = computeScaledDoseSummary(dose, scaleUnit, scaleValue);

  // Solid green (organic / prep / sowing) or solid blue (feeding / spray / rescue)
  const isPrepOrOrganic =
    step.is_pre_sowing ||
    step.is_barrier_step ||
    treatmentMode === "organic" ||
    step.bannerColor === "green" ||
    step.banner_color === "green";
  const headerCls =
    step.bannerColor === "blue" || (!isPrepOrOrganic && step.banner_color === "blue")
      ? "bg-blue-700 text-white"
      : "bg-green-700 text-white";

  const dasLabel =
    step.dasRange ||
    (step.das_start === step.das_end
      ? `Day ${step.das_start}`
      : `Days ${step.das_start}–${step.das_end}`);

  const cropLabel = cropName || effectiveCropId;
  const stageLabel = lang === "te" && step.stage_te ? step.stage_te : step.stage;
  const actionTitle =
    lang === "te" && step.title_te ? step.title_te : step.actionTitle || step.title;

  const categoryTitles: Record<CropVisualCategory, string> = {
    "pro-tray": "Pro-Tray Nursery",
    "direct-ridge": "Maize / Direct Seed Ridge",
    "trellis-vine": "Trellis Vine",
    "wet-paddy": "Wet Paddy Field",
    "leafy-bed": "Leafy Bed",
  };

  return (
    <div
      data-testid="visual-dose-card"
      className="overflow-hidden rounded-2xl border-2 border-slate-300 bg-white shadow-md flex flex-col"
    >
      {/* Top Colored Header Banner */}
      <div className={`px-4 py-3 ${headerCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-black tracking-tight leading-snug">
            {cropLabel} • Step {step.step_number}: {actionTitle}
          </h4>
          <span className="rounded-lg bg-black/25 px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap">
            {timingTag || `${dasLabel} · ${formattedDate}`}
          </span>
        </div>
        {parcelName && (
          <div className="mt-1 text-[11px] font-bold text-white/90">
            📍 {parcelName} · {scaleValue} {scaleUnit === "trays" ? "104-cavity pro-trays" : "Guntas"}
          </div>
        )}
      </div>

      {/* Center Image Area (Strict Per-Plant Path + Category SVG Fallback) */}
      <div className="relative bg-slate-100 aspect-[4/3] w-full overflow-hidden">
        {!imgError ? (
          <img
            key={resolvedUrl}
            src={resolvedUrl}
            alt={`${cropLabel} — ${actionTitle}`}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-amber-50 p-5 text-center">
            <CropCategoryIllustration
              category={category}
              cropLabel={cropLabel}
              className="h-36 w-56 rounded-xl shadow-sm border border-emerald-200"
            />
            <span className="mt-2 inline-block rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[11px] font-black text-emerald-900 uppercase tracking-wide">
              {cropLabel} · {categoryTitles[category]}
            </span>
            <p className="mt-1.5 text-sm font-black text-slate-900">{dose.product_name}</p>
            <p className="mt-0.5 text-xs font-semibold text-slate-600 line-clamp-2 max-w-md">
              {lang === "te" && step.action_te ? step.action_te : step.action}
            </p>
          </div>
        )}

        {/* Clear Corner Verification Badge */}
        <div
          data-testid="card-crop-stage-badge"
          className="absolute top-2.5 left-2.5 rounded-lg bg-slate-900/80 backdrop-blur-sm px-2.5 py-1 text-[11px] font-black text-white shadow"
        >
          {cropLabel} • {stageLabel}
        </div>

        {/* Live Scaled Batch Badge */}
        <div className="absolute bottom-2 right-2 rounded-lg bg-black/80 px-2.5 py-1 text-[11px] font-extrabold text-white">
          {scaled.batchPhrase}
        </div>
      </div>

      {/* Bottom Dynamic Dose Strip (Scaled to User's Trays / Guntas) */}
      <div
        data-testid="dynamic-dose-strip"
        className="border-t-2 border-slate-200 bg-slate-100 px-4 py-3 text-xs sm:text-sm font-bold text-slate-900 space-y-2"
      >
        {step.warning_badge && (
          <div className="rounded-lg border border-amber-400 bg-amber-100 px-2.5 py-1.5 text-xs font-black text-amber-950">
            ⚠️ {lang === "te" && step.warning_badge_te ? step.warning_badge_te : step.warning_badge}
          </div>
        )}
        <div className="flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-canopy shrink-0 mt-0.5" />
          <p className="leading-snug">
            <span className="font-black text-canopy">Dose:</span> {dose.per_liter_or_unit}{" "}
            <span className="font-black text-blue-900">→ {scaled.batchPhrase}</span>{" "}
            <span className="text-slate-400">|</span> {step.method || dose.application}{" "}
            <span className="text-slate-400">|</span>{" "}
            <span className="text-red-800">{step.purpose || dose.prevents}</span>
          </p>
        </div>
      </div>
    </div>
  );
};

// Backwards-compatible alias
export const VisualStepCard = VisualDoseCard;
