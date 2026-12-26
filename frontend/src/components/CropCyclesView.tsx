import React, { useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Droplets,
  Layers,
  Plus,
  ShieldAlert,
  Shovel,
  Sprout,
  Sun,
  Wand2,
} from "lucide-react";
import {
  CropCycle,
  CropProfile,
  FieldParcel,
  Lang,
  SeasonStageTemplate,
  SoilPrepLog,
} from "../types";

interface CropCyclesViewProps {
  lang: Lang;
  crops: CropProfile[];
  stageTemplates: SeasonStageTemplate[];
  cycles: CropCycle[];
  parcels: FieldParcel[];
  soilPrepLogs: SoilPrepLog[];
  onCreateCycle: (payload: {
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
  }) => Promise<void>;
  onCreateSoilPrep: (payload: Omit<SoilPrepLog, "id" | "created_at">) => Promise<void>;
}

const STAGE_SHORT: Record<number, { en: string; te: string }> = {
  1: { en: "1. Land Prep", te: "1. భూమి తయారీ" },
  2: { en: "2. Sowing/Nursery", te: "2. విత్తడం/నర్సరీ" },
  3: { en: "3. Transplant", te: "3. నాటు" },
  4: { en: "4. Vegetative", te: "4. పెరుగుదల" },
  5: { en: "5. Flowering", te: "5. పూత/కాయ" },
  6: { en: "6. Harvest", te: "6. కోత" },
};

function addDaysIso(isoDate: string, offset: number): string {
  const d = new Date(isoDate + "T00:00:00");
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

export const CropCyclesView: React.FC<CropCyclesViewProps> = ({
  lang,
  crops,
  stageTemplates,
  cycles,
  parcels,
  soilPrepLogs,
  onCreateCycle,
  onCreateSoilPrep,
}) => {
  const [showWizard, setShowWizard] = useState(false);
  const [cropFilter, setCropFilter] = useState("all");

  // Wizard state
  const [wizCropSlug, setWizCropSlug] = useState(crops[0]?.slug || "green-chilli");
  const [wizVariety, setWizVariety] = useState("");
  const [wizParcelId, setWizParcelId] = useState<string>("new");
  const [wizNewParcelName, setWizNewParcelName] = useState("");
  const [wizGuntas, setWizGuntas] = useState(5);
  const [wizSowingDate, setWizSowingDate] = useState(() => addDaysIso(new Date().toISOString().slice(0, 10), 14));
  const [wizSoilType, setWizSoilType] = useState("Red Sandy Loam");
  const [wizIrrigation, setWizIrrigation] = useState("Borewell Drip (4 LPH)");
  const [wizBedHeight, setWizBedHeight] = useState(18);
  const [wizManureType, setWizManureType] = useState("Buffalo/Cow Dung");
  const [wizNotes, setWizNotes] = useState("");
  const [submittingCycle, setSubmittingCycle] = useState(false);

  // Stage 1 Soil Prep Logger state
  const [prepParcelId, setPrepParcelId] = useState<number>(parcels[0]?.id || 1);
  const [prepDeepPlough, setPrepDeepPlough] = useState(true);
  const [prepSolarize, setPrepSolarize] = useState(true);
  const [prepBedHeight, setPrepBedHeight] = useState(18);
  const [prepDrainageOk, setPrepDrainageOk] = useState(true);
  const [prepManureType, setPrepManureType] = useState("Buffalo/Cow Dung");
  const [prepPh, setPrepPh] = useState(6.5);
  const [prepMoisture, setPrepMoisture] = useState("optimal");
  const [prepNotes, setPrepNotes] = useState("");
  const [savingPrep, setSavingPrep] = useState(false);

  const selectedCrop = useMemo(
    () => crops.find((c) => c.slug === wizCropSlug) || crops[0],
    [crops, wizCropSlug]
  );

  const prepParcel = parcels.find((p) => p.id === prepParcelId);
  const prepCrop = crops.find((c) => c.slug === (prepParcel?.crop_slug || "green-chilli")) || crops[0];
  const prepGuntas = prepParcel?.area_guntas || 5;

  const filteredCycles = useMemo(() => {
    if (cropFilter === "all") return cycles;
    return cycles.filter((c) => c.crop_slug === cropFilter);
  }, [cycles, cropFilter]);

  const handleLaunchCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingCycle(true);
    try {
      await onCreateCycle({
        crop_slug: wizCropSlug,
        variety_name: wizVariety.trim() || `${selectedCrop?.name || ""} Hybrid`,
        parcel_id: wizParcelId === "new" ? null : Number(wizParcelId),
        new_parcel_name:
          wizParcelId === "new"
            ? wizNewParcelName.trim() || `${selectedCrop?.name || "Crop"} Block (${wizGuntas} Guntas)`
            : undefined,
        area_guntas: wizGuntas,
        sowing_date: wizSowingDate,
        soil_type: wizSoilType,
        irrigation_source: wizIrrigation,
        raised_bed_height_cm: wizBedHeight,
        manure_type: wizManureType,
        notes: wizNotes,
      });
      setShowWizard(false);
      setWizVariety("");
      setWizNewParcelName("");
      setWizNotes("");
    } finally {
      setSubmittingCycle(false);
    }
  };

  const handleSaveSoilPrep = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrep(true);
    try {
      const matchingCycle = cycles.find((c) => c.parcel_id === prepParcelId);
      await onCreateSoilPrep({
        parcel_id: prepParcelId,
        crop_cycle_id: matchingCycle?.id ?? null,
        log_date: new Date().toISOString().slice(0, 10),
        deep_ploughing_done: prepDeepPlough,
        solarization_done: prepSolarize,
        raised_bed_height_cm: prepBedHeight,
        drainage_ok: prepDrainageOk,
        manure_type: prepManureType,
        manure_kg: Math.round((prepCrop?.basal_manure_kg_per_gunta || 250) * prepGuntas),
        neem_cake_kg: Math.round((prepCrop?.neem_cake_kg_per_gunta || 5) * prepGuntas * 10) / 10,
        trichoderma_g: Math.round((prepCrop?.trichoderma_g_per_gunta || 50) * prepGuntas),
        soil_ph: prepPh,
        soil_moisture_status: prepMoisture,
        notes: prepNotes,
      });
      setPrepNotes("");
    } finally {
      setSavingPrep(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Add New Crop Cycle Wizard Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="h-6 w-6 text-canopy" />
            {lang === "te" ? "6-దశల పూర్తి పంట సీజన్ & భూమి తయారీ" : "6-Stage Multi-Crop Season Tracker & Land Prep"}
          </h2>
          <p className="text-xs font-semibold text-slate-600 mt-1">
            {lang === "te"
              ? "13 పంటలకు భూమి తయారీ (రోజు -14) నుండి కోత వరకు ఆటోమేటిక్ షెడ్యూల్ & వేరు కుళ్ళు నివారణ"
              : "Land Prep (Day -14) → Sowing/Nursery → Transplant → Vegetative → Flowering → Harvest across 13 crops"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowWizard((v) => !v)}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-canopy px-5 text-sm font-extrabold text-white shadow hover:bg-leaf"
        >
          <Plus className="h-5 w-5" />
          {lang === "te" ? "కొత్త పంట సీజన్ చేర్చు" : "Add New Crop Cycle"}
        </button>
      </div>

      {/* Add New Crop Cycle Wizard */}
      {showWizard && selectedCrop && (
        <form
          onSubmit={handleLaunchCycle}
          className="rounded-2xl border-2 border-canopy bg-white p-5 shadow-lg space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-lg font-black text-canopy flex items-center gap-2">
              <Wand2 className="h-5 w-5" />
              {lang === "te" ? "కొత్త పంట సీజన్ విజార్డ్ (ఆటో షెడ్యూల్)" : "Add New Crop Cycle Wizard"}
            </h3>
            <span className="rounded-full bg-sprout px-3 py-1 text-xs font-extrabold text-canopy">
              {lang === "te" ? selectedCrop.planting_method_te : selectedCrop.planting_method}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {lang === "te" ? "పంటను ఎంచుకోండి (11 పంటలు)" : "Select Crop (11 Supported)"}
              </label>
              <select
                value={wizCropSlug}
                onChange={(e) => setWizCropSlug(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              >
                {crops.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {lang === "te" ? `${c.name_te} (${c.name})` : `${c.name} (${c.planting_method})`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {lang === "te" ? "విత్తన రకం" : "Variety / Hybrid"}
              </label>
              <input
                type="text"
                value={wizVariety}
                onChange={(e) => setWizVariety(e.target.value)}
                placeholder={`e.g. ${selectedCrop.name} Local / F1`}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {lang === "te" ? "గుంటల విస్తీర్ణం (Guntas)" : "Area (Guntas · 40 = 1 Acre)"}
              </label>
              <input
                type="number"
                step="0.5"
                min={0.5}
                value={wizGuntas}
                onChange={(e) => setWizGuntas(Math.max(0.5, Number(e.target.value) || 1))}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-black"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {lang === "te" ? "విత్తే తేదీ (రోజు 0)" : "Target Sowing Date (Day 0)"}
              </label>
              <input
                type="date"
                value={wizSowingDate}
                onChange={(e) => setWizSowingDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {lang === "te" ? "పొలం మడి" : "Field Parcel"}
              </label>
              <select
                value={wizParcelId}
                onChange={(e) => setWizParcelId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
              >
                <option value="new">+ Create New Gunta Parcel</option>
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.parcel_name} ({p.area_guntas} Guntas)
                  </option>
                ))}
              </select>
            </div>

            {wizParcelId === "new" && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">New Parcel Name</label>
                <input
                  type="text"
                  value={wizNewParcelName}
                  onChange={(e) => setWizNewParcelName(e.target.value)}
                  placeholder={`${selectedCrop.name} Block`}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Basal Organic Manure</label>
              <select
                value={wizManureType}
                onChange={(e) => setWizManureType(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
              >
                <option value="Buffalo/Cow Dung">Decomposed Buffalo/Cow Dung</option>
                <option value="Vermicompost">Vermicompost</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Raised Bed Height (cm)</label>
              <input
                type="number"
                min={10}
                max={35}
                value={wizBedHeight}
                onChange={(e) => setWizBedHeight(Number(e.target.value) || 18)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>
          </div>

          {/* Live Gunta Calculator & 6-Stage Season Preview */}
          <div className="rounded-xl border border-green-200 bg-green-50 p-4 space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-canopy">
              {lang === "te"
                ? "ఆటోమేటిక్ గుంట గణన & సీజన్ ప్రివ్యూ (రోజు -14 నుండి కోత వరకు)"
                : "Auto-Calculated Gunta Population, Basal Amendments & Season Timeline"}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-bold">
              <div className="rounded-lg bg-white p-2.5 border border-green-200">
                <span className="text-slate-500 block">Population ({wizGuntas} Guntas)</span>
                <span className="text-base font-black text-canopy">
                  {Math.round(selectedCrop.plants_per_gunta * wizGuntas).toLocaleString()} plants
                </span>
                {selectedCrop.trays_per_gunta_104 > 0 && (
                  <span className="block text-[11px] text-slate-600">
                    ~{Math.ceil(selectedCrop.trays_per_gunta_104 * wizGuntas)} pro-trays (104-cell)
                  </span>
                )}
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-green-200">
                <span className="text-slate-500 block">Stage 1 Basal Mix</span>
                <span className="text-sm font-black text-slate-900">
                  {Math.round(selectedCrop.basal_manure_kg_per_gunta * wizGuntas)} kg {wizManureType}
                </span>
                <span className="block text-[11px] text-slate-600">
                  + {(selectedCrop.neem_cake_kg_per_gunta * wizGuntas).toFixed(1)} kg Neem Cake &{" "}
                  {Math.round(selectedCrop.trichoderma_g_per_gunta * wizGuntas)} g Trichoderma
                </span>
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-green-200">
                <span className="text-slate-500 block">Land Prep Starts (Day -14)</span>
                <span className="text-sm font-black text-amber-800">{addDaysIso(wizSowingDate, -14)}</span>
                <span className="block text-[11px] text-slate-600">Ploughing, solarization & beds</span>
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-green-200">
                <span className="text-slate-500 block">1st Harvest Target</span>
                <span className="text-sm font-black text-leaf">
                  {addDaysIso(wizSowingDate, selectedCrop.days_to_first_harvest)}
                </span>
                <span className="block text-[11px] text-slate-600">
                  Day {selectedCrop.days_to_first_harvest} ({selectedCrop.spacing_cm} cm)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 justify-end">
            <button
              type="button"
              onClick={() => setShowWizard(false)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-5 text-sm font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingCycle}
              className="min-h-[44px] rounded-xl bg-canopy px-6 text-sm font-extrabold text-white hover:bg-leaf disabled:opacity-60"
            >
              {submittingCycle
                ? "Generating Schedule..."
                : lang === "te"
                ? "సీజన్ ప్రారంభించి పనులు రూపొందించు"
                : "Launch Crop Cycle & Generate Season Schedule"}
            </button>
          </div>
        </form>
      )}

      {/* Crop Filter Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCropFilter("all")}
          className={`rounded-xl px-3.5 py-2 text-xs font-extrabold border ${
            cropFilter === "all" ? "bg-canopy text-white border-canopy" : "bg-white text-slate-700 border-slate-300"
          }`}
        >
          {lang === "te" ? "అన్ని పంటలు" : "All Active Crops"} ({cycles.length})
        </button>
        {Array.from(new Set(cycles.map((c) => c.crop_slug))).map((slug) => {
          const cObj = crops.find((x) => x.slug === slug);
          return (
            <button
              key={slug}
              type="button"
              onClick={() => setCropFilter(slug)}
              className={`rounded-xl px-3.5 py-2 text-xs font-extrabold border ${
                cropFilter === slug
                  ? "bg-canopy text-white border-canopy"
                  : "bg-white text-slate-700 border-slate-300"
              }`}
            >
              {lang === "te" && cObj ? cObj.name_te : cObj?.name || slug}
            </button>
          );
        })}
      </div>

      {/* 6-Stage Active Crop Cycle Cards */}
      <div className="grid gap-4 lg:grid-cols-2">
        {filteredCycles.map((cy) => {
          const crop = crops.find((c) => c.slug === cy.crop_slug);
          return (
            <div key={cy.id} className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-black text-slate-900 flex items-center gap-1.5">
                      <Sprout className="h-5 w-5 text-canopy" />
                      {lang === "te" && cy.crop_name_te ? cy.crop_name_te : cy.crop_name}
                    </h3>
                    <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-extrabold text-canopy">
                      {cy.variety_name}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-600 mt-1">
                    {cy.parcel_name} · {cy.area_guntas} Guntas · {cy.plant_population.toLocaleString()} plants ·{" "}
                    {cy.planting_method}
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1 text-xs font-black text-white">
                    <Calendar className="h-3.5 w-3.5" />
                    {cy.das < 0 ? `Prep Day ${cy.das}` : `DAS ${cy.das}`}
                    {cy.dat !== null && cy.dat >= 0 ? ` · DAT ${cy.dat}` : ""}
                  </span>
                </div>
              </div>

              {/* 6-Stage Progress Stepper */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[1, 2, 3, 4, 5, 6].map((stNum) => {
                  const skipped = stNum === 3 && cy.planting_method === "Direct Sowing";
                  const active = cy.current_stage === stNum;
                  const done = cy.current_stage > stNum && !skipped;
                  return (
                    <div
                      key={stNum}
                      className={`rounded-xl border px-2 py-2 text-center text-[11px] font-extrabold ${
                        skipped
                          ? "border-dashed border-slate-200 bg-slate-50 text-slate-400"
                          : active
                          ? "border-canopy bg-sprout text-canopy shadow-sm"
                          : done
                          ? "border-green-300 bg-green-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      {lang === "te" ? STAGE_SHORT[stNum].te : STAGE_SHORT[stNum].en}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600 border-t border-slate-100 pt-3">
                <span>Sowing: {cy.sowing_date}</span>
                {cy.transplant_date && <span>Transplant: {cy.transplant_date}</span>}
                <span>1st Harvest: {cy.expected_first_harvest}</span>
              </div>

              {crop && (
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-[11px] font-extrabold text-red-800 flex items-center gap-1 mr-1">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Watch:
                  </span>
                  {(lang === "te" ? crop.vulnerabilities_te : crop.vulnerabilities).map((v, i) => (
                    <span
                      key={i}
                      className="rounded-lg bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-bold text-red-900"
                    >
                      {v}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Stage 1: Land Preparation & Root-Rot Prevention Checklist & Logger */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveSoilPrep}
          className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black text-amber-950 flex items-center gap-2">
              <Shovel className="h-5 w-5 text-soil" />
              {lang === "te"
                ? "దశ 1: భూమి తయారీ & వేరు కుళ్ళు నివారణ లాగ్"
                : "Stage 1: Land Prep & Root-Rot Prevention Log"}
            </h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Parcel</label>
              <select
                value={prepParcelId}
                onChange={(e) => setPrepParcelId(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
              >
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.parcel_name} ({p.area_guntas} Guntas)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Manure Source</label>
              <select
                value={prepManureType}
                onChange={(e) => setPrepManureType(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
              >
                <option value="Buffalo/Cow Dung">Decomposed Buffalo/Cow Dung</option>
                <option value="Vermicompost">Vermicompost</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm font-bold">
            <label className="flex items-center gap-2 rounded-xl bg-white p-3 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={prepDeepPlough}
                onChange={(e) => setPrepDeepPlough(e.target.checked)}
                className="h-5 w-5 accent-canopy"
              />
              Deep Ploughing Done
            </label>
            <label className="flex items-center gap-2 rounded-xl bg-white p-3 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={prepSolarize}
                onChange={(e) => setPrepSolarize(e.target.checked)}
                className="h-5 w-5 accent-canopy"
              />
              <Sun className="h-4 w-4 text-amber-600" />
              Sun Solarization
            </label>
            <label className="flex items-center gap-2 rounded-xl bg-white p-3 border border-amber-200 cursor-pointer col-span-2">
              <input
                type="checkbox"
                checked={prepDrainageOk}
                onChange={(e) => setPrepDrainageOk(e.target.checked)}
                className="h-5 w-5 accent-canopy"
              />
              <Droplets className="h-4 w-4 text-sky-600" />
              Side Drainage Channels Clear (No Waterlogging / Root-Rot Risk)
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bed Height (cm)</label>
              <input
                type="number"
                value={prepBedHeight}
                onChange={(e) => setPrepBedHeight(Number(e.target.value) || 18)}
                className="w-full min-h-[40px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Soil pH</label>
              <input
                type="number"
                step="0.1"
                min={4.5}
                max={9.0}
                value={prepPh}
                onChange={(e) => setPrepPh(Number(e.target.value) || 6.5)}
                className="w-full min-h-[40px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Moisture</label>
              <select
                value={prepMoisture}
                onChange={(e) => setPrepMoisture(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-amber-300 bg-white px-2 text-sm font-bold"
              >
                <option value="optimal">Optimal</option>
                <option value="dry">Dry</option>
                <option value="waterlogged">Waterlogged</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl bg-white p-3 border border-amber-200 text-xs font-bold text-slate-800">
            Basal Dose ({prepGuntas} Guntas):{" "}
            <span className="text-canopy">
              {Math.round((prepCrop?.basal_manure_kg_per_gunta || 250) * prepGuntas)} kg {prepManureType}
            </span>{" "}
            + {(prepCrop?.neem_cake_kg_per_gunta || 5) * prepGuntas} kg Neem Cake +{" "}
            {Math.round((prepCrop?.trichoderma_g_per_gunta || 50) * prepGuntas)} g Trichoderma viride
          </div>

          <button
            type="submit"
            disabled={savingPrep}
            className="w-full min-h-[46px] rounded-xl bg-amber-800 text-sm font-extrabold text-white hover:bg-amber-900"
          >
            {savingPrep ? "Saving..." : "Log Stage 1 Soil & Root-Rot Readiness"}
          </button>
        </form>

        {/* Soil Prep History + 6-Stage Reference */}
        <div className="space-y-4">
          <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <h3 className="text-base font-extrabold text-slate-900">Recent Soil Prep & Readiness Logs</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {soilPrepLogs.map((sp) => {
                const pName = parcels.find((p) => p.id === sp.parcel_id)?.parcel_name || `Parcel #${sp.parcel_id}`;
                return (
                  <div key={sp.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-extrabold text-slate-900">
                      <span>{pName}</span>
                      <span className="text-canopy flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        pH {sp.soil_ph} · {sp.soil_moisture_status}
                      </span>
                    </div>
                    <div className="text-slate-700 font-semibold">
                      Bed {sp.raised_bed_height_cm} cm · {sp.manure_kg} kg {sp.manure_type} + {sp.neem_cake_kg} kg Neem +{" "}
                      {sp.trichoderma_g} g Trichoderma
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">6-Stage Full-Season Blueprint</h3>
            {stageTemplates.map((st) => (
              <div key={st.stage} className="rounded-xl bg-slate-50 px-3 py-2 text-xs border border-slate-200">
                <div className="font-extrabold text-canopy">
                  {lang === "te" ? st.name_te : st.name} <span className="text-slate-500">({st.day_range})</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
