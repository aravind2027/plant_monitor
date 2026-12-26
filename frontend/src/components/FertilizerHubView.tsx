import React, { useEffect, useState } from "react";
import {
  Beaker,
  Calculator,
  Clock,
  ExternalLink,
  RotateCcw,
  Timer,
  Youtube,
} from "lucide-react";
import { CropProfile, FermentationTimer, FertilizerRecipe, Lang } from "../types";
import { UI_TEXT } from "../lib/i18n";
import fertilizerVideosData from "../data/fertilizerVideos.json";
import {
  deleteFermentationTimer,
  getFermentationTimers,
  saveFermentationTimer,
} from "../lib/offlineDb";

interface FertilizerHubViewProps {
  lang: Lang;
  recipes: FertilizerRecipe[];
  crops: CropProfile[];
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return "00:00:00 (READY!)";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const FertilizerHubView: React.FC<FertilizerHubViewProps> = ({ lang, recipes, crops }) => {
  const t = UI_TEXT[lang];
  const [scaleMode, setScaleMode] = useState<"trays" | "gunta">("trays");
  const [trayCount, setTrayCount] = useState(21); // Default 21 pro-trays x 104 cavities
  const [guntaArea, setGuntaArea] = useState(10); // Default 10 Guntas
  const [cropFilter, setCropFilter] = useState<string>("all");
  const [timers, setTimers] = useState<Record<string, FermentationTimer>>({});
  const [nowMs, setNowMs] = useState(Date.now());
  const allRecipes = recipes && recipes.length > 0 ? recipes : (fertilizerVideosData as FertilizerRecipe[]);
  const displayRecipes =
    cropFilter === "all"
      ? allRecipes
      : allRecipes.filter((r) => !r.beneficial_crops?.length || r.beneficial_crops.includes(cropFilter));

  useEffect(() => {
    getFermentationTimers().then((list) => {
      const map: Record<string, FermentationTimer> = {};
      list.forEach((tm) => (map[tm.slug] = tm));
      setTimers(map);
    });
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const computeMultiplier = (r: FertilizerRecipe) => {
    // 1 Gunta field parcel ~ equivalent input demand of 10 pro-trays for drench/foliar scaling
    const targetInTrays = scaleMode === "trays" ? trayCount : guntaArea * 10;
    const baseInTrays = r.base_unit_type === "gunta" ? r.base_unit_value * 10 : r.base_unit_value;
    return targetInTrays / Math.max(0.1, baseInTrays);
  };

  const handleStartTimer = async (r: FertilizerRecipe) => {
    const timer: FermentationTimer = {
      slug: r.slug,
      recipeName: r.name,
      recipeNameTe: r.name_te,
      startedAt: Date.now(),
      durationHours: r.fermentation_hours,
    };
    await saveFermentationTimer(timer);
    setTimers((prev) => ({ ...prev, [r.slug]: timer }));
  };

  const handleResetTimer = async (slug: string) => {
    await deleteFermentationTimer(slug);
    setTimers((prev) => {
      const copy = { ...prev };
      delete copy[slug];
      return copy;
    });
  };

  return (
    <div className="space-y-6">
      {/* Batch-Scaled Calculator Controls */}
      <div className="rounded-2xl border-2 border-green-300 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <Beaker className="h-6 w-6 text-canopy" />
              {t.fertTitle}
            </h2>
            <p className="text-xs font-semibold text-slate-600 mt-1">
              {lang === "te"
                ? "ట్రేలు లేదా గుంటల ఆధారంగా నీరు, బెల్లం & పదార్థాల కొలతలు ఆటోమేటిక్‌గా మారతాయి"
                : "Auto-scales water liters, peel/ash/compost weights, and dilution ratios by tray count or Gunta area"}
            </p>
          </div>
          <div className="inline-flex rounded-xl border-2 border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setScaleMode("trays")}
              className={`rounded-lg px-4 py-2 text-xs font-extrabold transition ${
                scaleMode === "trays" ? "bg-canopy text-white shadow" : "text-slate-700"
              }`}
            >
              {t.traysUnit}
            </button>
            <button
              type="button"
              onClick={() => setScaleMode("gunta")}
              className={`rounded-lg px-4 py-2 text-xs font-extrabold transition ${
                scaleMode === "gunta" ? "bg-canopy text-white shadow" : "text-slate-700"
              }`}
            >
              {t.guntaUnit}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-green-50 p-4 border border-green-200">
          <Calculator className="h-6 w-6 text-canopy shrink-0" />
          {scaleMode === "trays" ? (
            <div className="flex-1 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  {t.scaleBy}: <span className="text-canopy">{trayCount} Trays</span> ({trayCount * 104}{" "}
                  {lang === "te" ? "గుంటలు/మొక్కలు" : "cavities"})
                </div>
                <div className="text-xs text-slate-600">
                  {lang === "te" ? "ప్రతి ట్రేకు 104 గుంటలు" : "Standard 104-cavity cocopeat pro-trays"}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={trayCount}
                  onChange={(e) => setTrayCount(Number(e.target.value))}
                  className="w-36 accent-canopy"
                />
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={trayCount}
                  onChange={(e) => setTrayCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-20 min-h-[42px] rounded-xl border-2 border-green-400 bg-white text-center text-base font-black"
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  {t.scaleBy}: <span className="text-canopy">{guntaArea} Guntas</span> ({(guntaArea / 40).toFixed(2)}{" "}
                  Acres)
                </div>
                <div className="text-xs text-slate-600">
                  {lang === "te" ? "1 ఎకరం = 40 గుంటలు" : "1 Acre = 40 Guntas (~1,100 chilli plants / 10 Guntas)"}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={40}
                  value={guntaArea}
                  onChange={(e) => setGuntaArea(Number(e.target.value))}
                  className="w-36 accent-canopy"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={guntaArea}
                  onChange={(e) => setGuntaArea(Math.max(1, Number(e.target.value) || 1))}
                  className="w-20 min-h-[42px] rounded-xl border-2 border-green-400 bg-white text-center text-base font-black"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Crop Suitability Filter Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCropFilter("all")}
          className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold border ${
            cropFilter === "all" ? "bg-canopy text-white border-canopy" : "bg-white text-slate-700 border-slate-300"
          }`}
        >
          {t.allCrops}
        </button>
        {crops.map((c) => (
          <button
            key={c.slug}
            type="button"
            onClick={() => setCropFilter(c.slug)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold border ${
              cropFilter === c.slug
                ? "bg-canopy text-white border-canopy"
                : "bg-white text-slate-700 border-slate-300 hover:bg-green-50"
            }`}
          >
            {lang === "te" ? c.name_te : c.name}
          </button>
        ))}
      </div>

      {/* Recipes & Video Hub Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {displayRecipes.map((r) => {
          const mult = computeMultiplier(r);
          const scaledWater = (r.water_liters_per_base * mult).toFixed(1);
          const activeTimer = timers[r.slug];
          const remainingMs = activeTimer
            ? activeTimer.startedAt + activeTimer.durationHours * 3600 * 1000 - nowMs
            : 0;
          const ytWatchUrl = r.youtube_video_id
            ? `https://www.youtube.com/watch?v=${r.youtube_video_id}`
            : `https://www.youtube.com/results?search_query=${encodeURIComponent(r.youtube_title || r.name)}`;

          return (
            <div
              key={r.id}
              className="rounded-2xl border-2 border-slate-200 bg-white overflow-hidden shadow-sm flex flex-col justify-between"
            >
              {/* Always-visible Embedded YouTube Video Player + Direct Watch Fallback */}
              {r.youtube_video_id && (
                <div className="bg-slate-950">
                  <div className="aspect-video w-full">
                    <iframe
                      className="h-full w-full"
                      src={`https://www.youtube.com/embed/${r.youtube_video_id}?rel=0`}
                      title={r.youtube_title || r.name}
                      loading="lazy"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 px-4 py-2 bg-slate-900 text-xs text-slate-200">
                    <span className="truncate font-semibold flex items-center gap-1.5">
                      <Youtube className="h-4 w-4 text-chilli shrink-0" />
                      {lang === "te" ? r.youtube_title_te : r.youtube_title}
                    </span>
                    <a
                      href={ytWatchUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-red-700"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Watch on YouTube
                    </a>
                  </div>
                </div>
              )}

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-black text-slate-900">
                        {lang === "te" ? r.name_te : r.name}
                      </h3>
                      <span className="inline-block mt-1 rounded-full bg-green-100 px-3 py-0.5 text-xs font-bold text-green-900">
                        {lang === "te" ? r.stage_fit_te : r.stage_fit}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-purple-100 px-3 py-1.5 text-xs font-extrabold text-purple-900">
                      <Clock className="h-4 w-4" />
                      {r.fermentation_hours}h Prep
                    </span>
                  </div>

                  <p className="text-sm text-slate-700">
                    {lang === "te" ? r.benefits_te : r.benefits}
                  </p>

                  {r.beneficial_crops && r.beneficial_crops.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {r.beneficial_crops.map((slug) => {
                        const c = crops.find((x) => x.slug === slug);
                        return (
                          <span
                            key={slug}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-900"
                          >
                            {lang === "te" && c ? c.name_te : c?.name || slug}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Scaled Quantities & Dilution Ratio */}
                  <div className="rounded-xl border border-green-200 bg-green-50/70 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-canopy border-b border-green-200 pb-1.5">
                      <span>{t.totalWater}: {scaledWater} L</span>
                      <span>{t.dilution}: {lang === "te" ? r.dilution_ratio_te : r.dilution_ratio}</span>
                    </div>
                    <ul className="space-y-1.5">
                      {r.ingredients.map((ing, i) => {
                        const scaledAmt = ing.amount * mult;
                        const formatted =
                          scaledAmt >= 1000 && ing.unit === "g"
                            ? `${(scaledAmt / 1000).toFixed(2)} kg`
                            : `${scaledAmt >= 10 ? Math.round(scaledAmt) : scaledAmt.toFixed(1)} ${ing.unit}`;
                        return (
                          <li key={i} className="flex items-center justify-between text-sm font-semibold text-slate-800">
                            <span>{lang === "te" ? ing.name_te : ing.name}</span>
                            <span className="font-black text-canopy">{formatted}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* Step-by-Step Recipe */}
                  <ol className="space-y-1.5 text-xs font-medium text-slate-700 list-decimal pl-5">
                    {(lang === "te" ? r.steps_te : r.steps).map((st, idx) => (
                      <li key={idx}>{st}</li>
                    ))}
                  </ol>
                </div>

                {/* Fermentation Countdown Timer */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  {activeTimer ? (
                    <div className="flex items-center justify-between rounded-xl border-2 border-purple-300 bg-purple-50 px-4 py-3">
                      <div>
                        <div className="text-xs font-bold text-purple-900">{t.timerRunning}</div>
                        <div className="text-lg font-black tabular-nums text-purple-950">
                          {formatRemaining(remainingMs)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleResetTimer(r.slug)}
                        className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-bold text-purple-900 border border-purple-200"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.resetTimer}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStartTimer(r)}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-purple-700 px-4 text-sm font-extrabold text-white hover:bg-purple-800"
                    >
                      <Timer className="h-4 w-4" />
                      {t.startTimer} ({r.fermentation_hours}h)
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
