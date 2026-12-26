import React, { useState } from "react";
import {
  Bug,
  CloudRain,
  Droplets,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Thermometer,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CropProfile, DiseaseRiskForecast, FieldParcel, Lang, StickyTrapLog } from "../types";
import { UI_TEXT, translateRiskLevel } from "../lib/i18n";

interface OutbreakForecastViewProps {
  lang: Lang;
  forecasts: DiseaseRiskForecast[];
  traps: StickyTrapLog[];
  parcels: FieldParcel[];
  crops: CropProfile[];
  onRefreshForecast: (params: {
    latitude: number;
    longitude: number;
    location_name: string;
    crop_age_days: number;
  }) => Promise<void>;
  onSaveTrapLog: (payload: {
    parcel_id: number | null;
    log_date: string;
    trap_count: number;
    whitefly_count: number;
    thrips_count: number;
    mite_damage_score: number;
    notes: string;
  }) => Promise<void>;
}

const PRESET_LOCATIONS = [
  { name: "Guntur Chilli Belt, AP", lat: 16.3067, lon: 80.4365 },
  { name: "Warangal, Telangana", lat: 17.9689, lon: 79.5941 },
  { name: "Khammam, Telangana", lat: 17.2473, lon: 80.1514 },
  { name: "Byadgi, Karnataka", lat: 14.6776, lon: 75.4894 },
];

export const OutbreakForecastView: React.FC<OutbreakForecastViewProps> = ({
  lang,
  forecasts,
  traps,
  parcels,
  crops,
  onRefreshForecast,
  onSaveTrapLog,
}) => {
  const t = UI_TEXT[lang];
  const [locIdx, setLocIdx] = useState(0);
  const [cropAge, setCropAge] = useState(21);
  const [selectedCropSlug, setSelectedCropSlug] = useState<string>(crops[0]?.slug || "green-chilli");
  const [refreshing, setRefreshing] = useState(false);

  const [parcelId, setParcelId] = useState<string>(parcels[0] ? String(parcels[0].id) : "");
  const [trapCount, setTrapCount] = useState(4);
  const [whiteflyCount, setWhiteflyCount] = useState(16);
  const [thripsCount, setThripsCount] = useState(20);
  const [miteScore, setMiteScore] = useState(2);
  const [trapNotes, setTrapNotes] = useState("");
  const [savingTrap, setSavingTrap] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const loc = PRESET_LOCATIONS[locIdx];
      await onRefreshForecast({
        latitude: loc.lat,
        longitude: loc.lon,
        location_name: loc.name,
        crop_age_days: cropAge,
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveTrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTrap(true);
    try {
      await onSaveTrapLog({
        parcel_id: parcelId ? Number(parcelId) : null,
        log_date: new Date().toISOString().slice(0, 10),
        trap_count: trapCount,
        whitefly_count: whiteflyCount,
        thrips_count: thripsCount,
        mite_damage_score: miteScore,
        notes: trapNotes,
      });
      setTrapNotes("");
    } finally {
      setSavingTrap(false);
    }
  };

  const levelBadge = (level: string) => {
    if (level === "High") return "bg-red-100 text-red-900 border-red-300";
    if (level === "Moderate") return "bg-amber-100 text-amber-900 border-amber-300";
    return "bg-green-100 text-green-900 border-green-300";
  };

  const chartData = forecasts.map((f) => ({
    date: f.forecast_date.slice(5),
    DampingOff: f.damping_off_score,
    CLCV: f.clcv_vector_score,
    FungalSpot: f.fungal_spot_score,
    Humidity: f.humidity_pct,
  }));

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-6 w-6 text-chilli" />
              {t.outbreakTitle}
            </h2>
            <p className="text-xs font-semibold text-slate-600 mt-1">
              {forecasts[0]
                ? `${forecasts[0].location_name} · Source: ${forecasts[0].weather_source}`
                : "Open-Meteo 7-day weather + Sticky-trap ML scorer"}
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-canopy px-5 text-sm font-extrabold text-white hover:bg-leaf disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {t.refreshForecast}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2">
            <MapPin className="h-4 w-4 text-canopy shrink-0" />
            <select
              value={locIdx}
              onChange={(e) => setLocIdx(Number(e.target.value))}
              className="w-full bg-transparent text-sm font-bold text-slate-800"
            >
              {PRESET_LOCATIONS.map((loc, idx) => (
                <option key={loc.name} value={idx}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2">
            <select
              value={selectedCropSlug}
              onChange={(e) => setSelectedCropSlug(e.target.value)}
              className="w-full bg-transparent text-sm font-bold text-canopy"
            >
              {crops.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {lang === "te" ? c.name_te : c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-300 px-3 py-2">
            <span className="text-sm font-bold text-slate-700">
              {lang === "te" ? "పంట వయస్సు (రోజులు)" : "Crop Age (Days After Sowing)"}
            </span>
            <input
              type="number"
              min={1}
              max={150}
              value={cropAge}
              onChange={(e) => setCropAge(Number(e.target.value) || 21)}
              className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center text-sm font-black"
            />
          </div>
        </div>

        {(() => {
          const activeCrop = crops.find((c) => c.slug === selectedCropSlug);
          if (!activeCrop) return null;
          return (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50/70 border border-red-200 px-3.5 py-2 text-xs">
              <span className="font-extrabold text-red-900">
                {lang === "te" ? `${activeCrop.name_te} ప్రధాన వ్యాధులు:` : `${activeCrop.name} Key Vulnerabilities:`}
              </span>
              {(lang === "te" ? activeCrop.vulnerabilities_te : activeCrop.vulnerabilities).map((v, idx) => (
                <span key={idx} className="rounded-lg bg-white px-2 py-0.5 font-bold text-red-900 border border-red-200">
                  {v}
                </span>
              ))}
            </div>
          );
        })()}
      </div>

      {/* 7-Day Risk Probability Chart */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-base font-extrabold text-slate-900 mb-3">
          {lang === "te" ? "7 రోజుల వ్యాధి ప్రమాద స్కోర్ (%)" : "7-Day Disease Risk Probability (%)"}
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 12, fontWeight: 700 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              <Area type="monotone" dataKey="DampingOff" name={t.dampingOff} stroke="#78350F" fill="#FDE68A" fillOpacity={0.5} strokeWidth={2.5} />
              <Area type="monotone" dataKey="CLCV" name={t.clcvVector} stroke="#DC2626" fill="#FECACA" fillOpacity={0.45} strokeWidth={2.5} />
              <Area type="monotone" dataKey="FungalSpot" name={t.fungalSpot} stroke="#15803D" fill="#BBF7D0" fillOpacity={0.45} strokeWidth={2.5} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Daily Forecast Cards */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {forecasts.map((f) => (
          <div key={f.id} className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-base font-black text-slate-900">{f.forecast_date}</span>
              <span className="text-xs font-bold text-slate-600">Day {f.crop_age_days}</span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-bold text-slate-700">
              <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-2">
                <Thermometer className="h-4 w-4 text-orange-600" />
                {f.temp_max_c}°/{f.temp_min_c}°
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-2">
                <Droplets className="h-4 w-4 text-sky-600" />
                {f.humidity_pct}% RH
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-2">
                <CloudRain className="h-4 w-4 text-blue-700" />
                {f.rain_mm}mm · {f.leaf_wetness_hours}h
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">{t.dampingOff}</span>
                <span className={`rounded-full border px-2.5 py-0.5 font-extrabold ${levelBadge(f.damping_off_level)}`}>
                  {translateRiskLevel(f.damping_off_level, lang)} ({f.damping_off_score}%)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">{t.clcvVector}</span>
                <span className={`rounded-full border px-2.5 py-0.5 font-extrabold ${levelBadge(f.clcv_vector_level)}`}>
                  {translateRiskLevel(f.clcv_vector_level, lang)} ({f.clcv_vector_score}%)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">{t.fungalSpot}</span>
                <span className={`rounded-full border px-2.5 py-0.5 font-extrabold ${levelBadge(f.fungal_spot_level)}`}>
                  {translateRiskLevel(f.fungal_spot_level, lang)} ({f.fungal_spot_score}%)
                </span>
              </div>
            </div>

            <p className="rounded-xl bg-slate-50 p-2.5 text-xs font-semibold text-slate-800">
              {lang === "te" && f.advisory_te ? f.advisory_te : f.advisory}
            </p>
          </div>
        ))}
      </div>

      {/* Yellow Sticky-Trap Logger */}
      <form onSubmit={handleSaveTrap} className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bug className="h-5 w-5 text-amber-800" />
          <h3 className="text-lg font-extrabold text-amber-950">{t.stickyTrapTitle}</h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Parcel</label>
            <select
              value={parcelId}
              onChange={(e) => setParcelId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold"
            >
              {parcels.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.parcel_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">{t.trapsChecked}</label>
            <input
              type="number"
              min={1}
              value={trapCount}
              onChange={(e) => setTrapCount(Number(e.target.value) || 1)}
              className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">{t.whiteflies}</label>
            <input
              type="number"
              min={0}
              value={whiteflyCount}
              onChange={(e) => setWhiteflyCount(Number(e.target.value) || 0)}
              className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">{t.thrips}</label>
            <input
              type="number"
              min={0}
              value={thripsCount}
              onChange={(e) => setThripsCount(Number(e.target.value) || 0)}
              className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Mite Score (0-10)</label>
            <input
              type="number"
              min={0}
              max={10}
              value={miteScore}
              onChange={(e) => setMiteScore(Number(e.target.value) || 0)}
              className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            value={trapNotes}
            onChange={(e) => setTrapNotes(e.target.value)}
            placeholder={lang === "te" ? "గమనికలు (ఉదా: పడమర అంచు)..." : "Field observation notes..."}
            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm"
          />
          <button
            type="submit"
            disabled={savingTrap}
            className="min-h-[44px] rounded-xl bg-amber-800 px-5 text-sm font-extrabold text-white hover:bg-amber-900"
          >
            {t.saveTrapLog}
          </button>
        </div>

        {traps.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            {traps.slice(0, 4).map((tr) => (
              <div key={tr.id} className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-800 border border-amber-200">
                {tr.log_date}: {tr.whitefly_count} Whitefly · {tr.thrips_count} Thrips ({tr.trap_count} traps)
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
};
