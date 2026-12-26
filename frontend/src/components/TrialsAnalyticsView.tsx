import React, { useState } from "react";
import {
  BarChart3,
  Download,
  IndianRupee,
  Plus,
  Printer,
  Sprout,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalyticsSummary, Batch, FieldParcel, Lang } from "../types";
import { UI_TEXT } from "../lib/i18n";

interface TrialsAnalyticsViewProps {
  lang: Lang;
  analytics: AnalyticsSummary | null;
  batches: Batch[];
  parcels: FieldParcel[];
  onCreateBatch: (payload: Record<string, unknown>) => Promise<void>;
  onLogHarvest: (payload: {
    parcel_id: number;
    harvest_date: string;
    picking_number: number;
    weight_kg: number;
    grade: string;
    market_price_per_kg: number;
    picking_cost_inr: number;
    notes: string;
  }) => Promise<void>;
}

export const TrialsAnalyticsView: React.FC<TrialsAnalyticsViewProps> = ({
  lang,
  analytics,
  batches,
  parcels,
  onCreateBatch,
  onLogHarvest,
}) => {
  const t = UI_TEXT[lang];
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [batchCode, setBatchCode] = useState("");
  const [varietyName, setVarietyName] = useState("Sarpan Chilli-132");
  const [trayCount, setTrayCount] = useState(21);
  const [seedCost, setSeedCost] = useState(1450);

  const [harvestParcelId, setHarvestParcelId] = useState<number>(parcels[0]?.id || 1);
  const [weightKg, setWeightKg] = useState(180);
  const [pricePerKg, setPricePerKg] = useState(45);
  const [pickingCost, setPickingCost] = useState(1300);
  const [pickingNum, setPickingNum] = useState(3);
  const [harvestNotes, setHarvestNotes] = useState("");

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchCode.trim()) return;
    await onCreateBatch({
      batch_code: batchCode.trim(),
      variety_name: varietyName,
      variety_name_te: varietyName.includes("Sarpan") ? "సర్పన్ మిరప-132" : "వి.ఎన్.ఆర్-145",
      tray_count: trayCount,
      cavities_per_tray: 104,
      sowing_date: new Date().toISOString().slice(0, 10),
      germinated_count: Math.round(trayCount * 104 * 0.94),
      surviving_healthy_count: Math.round(trayCount * 104 * 0.9),
      seed_cost_inr: seedCost,
      media_tray_cost_inr: trayCount * 56,
      input_care_cost_inr: 350,
      status: "nursery",
    });
    setBatchCode("");
    setShowBatchForm(false);
  };

  const handleHarvestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLogHarvest({
      parcel_id: harvestParcelId,
      harvest_date: new Date().toISOString().slice(0, 10),
      picking_number: pickingNum,
      weight_kg: weightKg,
      grade: "Grade A Dark Green",
      market_price_per_kg: pricePerKg,
      picking_cost_inr: pickingCost,
      notes: harvestNotes,
    });
    setHarvestNotes("");
  };

  const varietyChart = (analytics?.variety_comparison || []).map((v) => ({
    variety: v.variety_name,
    SurvivalPct: v.survival_pct,
    YieldPerGunta: v.yield_per_gunta_kg,
    NetProfitK: Math.round(v.net_profit_inr / 100) / 10, // ₹ in thousands
  }));

  return (
    <div className="space-y-6">
      {/* Header + Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-canopy" />
            {t.trialsTitle}
          </h2>
          <p className="text-xs font-semibold text-slate-600 mt-1">{t.sarpanVsVnr}</p>
        </div>

        <div className="flex flex-wrap gap-2 no-print">
          <button
            type="button"
            onClick={() => setShowBatchForm((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-canopy px-4 text-xs font-extrabold text-white"
          >
            <Plus className="h-4 w-4" />
            {t.newBatchBtn}
          </button>
          <a
            href="/api/export/csv"
            download="chilli_nursery_trial_report.csv"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-canopy" />
            {t.exportCsv}
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4 text-canopy" />
            {t.printReport}
          </button>
        </div>
      </div>

      {/* Add Batch Form */}
      {showBatchForm && (
        <form onSubmit={handleBatchSubmit} className="rounded-2xl border-2 border-green-300 bg-green-50 p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              value={batchCode}
              onChange={(e) => setBatchCode(e.target.value)}
              placeholder="Batch Code (e.g. TRIAL-SC-DEC)"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold"
            />
            <input
              type="text"
              value={varietyName}
              onChange={(e) => setVarietyName(e.target.value)}
              placeholder="Variety Name"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold"
            />
            <input
              type="number"
              min={1}
              value={trayCount}
              onChange={(e) => setTrayCount(Number(e.target.value) || 21)}
              placeholder="Trays (104 cavities each)"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold"
            />
            <input
              type="number"
              min={0}
              value={seedCost}
              onChange={(e) => setSeedCost(Number(e.target.value) || 0)}
              placeholder="Seed Cost (INR)"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold"
            />
          </div>
          <button type="submit" className="min-h-[42px] rounded-xl bg-canopy px-5 text-xs font-extrabold text-white">
            Save 104-Cavity Nursery Batch
          </button>
        </form>
      )}

      {/* Variety Comparison Summary Cards */}
      {analytics && (
        <div className="grid gap-4 md:grid-cols-2">
          {analytics.variety_comparison.map((vc) => (
            <div key={vc.variety_name} className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <Sprout className="h-5 w-5 text-canopy" />
                  {lang === "te" && vc.variety_name_te ? vc.variety_name_te : vc.variety_name}
                </h3>
                <span className="rounded-full bg-sprout px-3 py-1 text-xs font-extrabold text-canopy">
                  {vc.trays} Trays · {vc.field_guntas} Guntas
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-xs font-semibold text-slate-500">{t.survival}</div>
                  <div className="text-lg font-black text-canopy">{vc.survival_pct}%</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-xs font-semibold text-slate-500">{t.costPerPlant}</div>
                  <div className="text-lg font-black text-slate-900">₹{vc.cost_per_transplant}</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-xs font-semibold text-slate-500">{t.yieldPerGunta}</div>
                  <div className="text-lg font-black text-leaf">{vc.yield_per_gunta_kg} kg</div>
                </div>
                <div className="rounded-xl bg-green-50 p-3 border border-green-200">
                  <div className="text-xs font-semibold text-green-800">{t.netProfit}</div>
                  <div className="text-lg font-black text-green-900">₹{Math.round(vc.net_profit_inr).toLocaleString()}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Recharts Variety ROI & Yield Chart */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-base font-extrabold text-slate-900 mb-3 flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-canopy" />
          {lang === "te" ? "రకాల వారీగా ఆరోగ్య శాతం, గుంట దిగుబడి & నికర లాభం" : "Variety Comparison: Survival %, Yield/Gunta (kg) & Net Profit (₹k)"}
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={varietyChart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="variety" tick={{ fontSize: 12, fontWeight: 700 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="SurvivalPct" name="Healthy Survival %" fill="#15803D" radius={[6, 6, 0, 0]} />
              <Bar dataKey="YieldPerGunta" name="Yield / Gunta (kg)" fill="#D97706" radius={[6, 6, 0, 0]} />
              <Bar dataKey="NetProfitK" name="Net Profit (₹ '000)" fill="#14532D" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Pro-Tray Nursery Batches Table */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
        <h3 className="text-base font-extrabold text-slate-900 mb-3">
          {lang === "te" ? "104-గుంటల ప్రో-ట్రే నర్సరీ బ్యాచ్‌లు" : "104-Cavity Pro-Tray Nursery Batches"}
        </h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-extrabold uppercase text-slate-500">
              <th className="py-2 pr-3">Batch</th>
              <th className="py-2 pr-3">Variety</th>
              <th className="py-2 pr-3">Scale</th>
              <th className="py-2 pr-3">{t.germination}</th>
              <th className="py-2 pr-3">{t.survival}</th>
              <th className="py-2 pr-3">{t.costPerPlant}</th>
              <th className="py-2">Substrate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium">
            {batches.map((b) => (
              <tr key={b.id}>
                <td className="py-3 pr-3 font-extrabold text-slate-900">{b.batch_code}</td>
                <td className="py-3 pr-3 font-bold text-canopy">
                  {lang === "te" && b.variety_name_te ? b.variety_name_te : b.variety_name}
                </td>
                <td className="py-3 pr-3">
                  {b.tray_count}×{b.cavities_per_tray} ({b.total_cavities})
                </td>
                <td className="py-3 pr-3">{b.germination_pct}%</td>
                <td className="py-3 pr-3 font-bold text-leaf">
                  {b.survival_pct}% ({b.surviving_healthy_count})
                </td>
                <td className="py-3 pr-3 font-bold">₹{b.cost_per_healthy_transplant}</td>
                <td className="py-3 text-xs text-slate-600">
                  {lang === "te" && b.substrate_mix_te ? b.substrate_mix_te : b.substrate_mix}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Irrigated Gunta Parcels + Harvest Logger */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-base font-extrabold text-slate-900">
            {lang === "te" ? "నీటిపారుదల గుంట మడులు" : "Irrigated Field Plots (Guntas)"}
          </h3>
          {parcels.map((p) => (
            <div key={p.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900">
                  {lang === "te" && p.parcel_name_te ? p.parcel_name_te : p.parcel_name}
                </span>
                <span className="rounded-full bg-green-100 px-3 py-0.5 text-xs font-extrabold text-canopy">
                  {p.area_guntas} Guntas · {p.variety_name}
                </span>
              </div>
              <div className="text-xs text-slate-600">
                {p.irrigation_source} · {p.mulch_type}
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-bold">
                <div className="rounded-lg bg-white p-2 border border-slate-200">
                  Harvest: {p.total_harvest_kg} kg ({p.yield_kg_per_gunta} kg/Gunta)
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-200">
                  Revenue: ₹{Math.round(p.total_revenue_inr).toLocaleString()}
                </div>
                <div className="rounded-lg bg-green-100 p-2 text-green-900">
                  ROI: {p.roi_pct}% (₹{Math.round(p.net_profit_inr).toLocaleString()})
                </div>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleHarvestSubmit} className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm space-y-3 no-print">
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-canopy" />
            {t.logHarvest}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Gunta Parcel</label>
              <select
                value={harvestParcelId}
                onChange={(e) => setHarvestParcelId(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              >
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.parcel_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Picking #</label>
              <input
                type="number"
                min={1}
                value={pickingNum}
                onChange={(e) => setPickingNum(Number(e.target.value) || 1)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Harvest Weight (kg)</label>
              <input
                type="number"
                step="0.5"
                min={1}
                value={weightKg}
                onChange={(e) => setWeightKg(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Market Price (₹/kg)</label>
              <input
                type="number"
                step="0.5"
                min={1}
                value={pricePerKg}
                onChange={(e) => setPricePerKg(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Picking Labour Cost (₹)</label>
              <input
                type="number"
                min={0}
                value={pickingCost}
                onChange={(e) => setPickingCost(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={harvestNotes}
                onChange={(e) => setHarvestNotes(e.target.value)}
                placeholder="Pod quality / market yard"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-canopy text-sm font-extrabold text-white hover:bg-leaf"
          >
            {t.saveHarvest} (+₹{(weightKg * pricePerKg).toLocaleString()})
          </button>
        </form>
      </div>
    </div>
  );
};
