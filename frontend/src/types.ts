export type Lang = "en" | "te";
export type ScanMode = "auto" | "leaf" | "tray";

export interface TrayMetrics {
  germination_coverage_pct: number;
  filled_cells_est: number;
  total_cells_grid: number;
  empty_cell_gaps_count: number;
  empty_cell_gaps_pct: number;
  wet_surface_risk_pct: number;
  moisture_status: string;
  moisture_status_te?: string;
  yellow_trap_detected: boolean;
  yellow_trap_pct: number;
}

export interface Batch {
  id: number;
  batch_code: string;
  variety_name: string;
  variety_name_te: string;
  tray_count: number;
  cavities_per_tray: number;
  total_cavities: number;
  substrate_mix: string;
  substrate_mix_te: string;
  sowing_date: string;
  expected_transplant_date: string | null;
  actual_transplant_date: string | null;
  germinated_count: number;
  surviving_healthy_count: number;
  seed_cost_inr: number;
  media_tray_cost_inr: number;
  input_care_cost_inr: number;
  treatment_protocol: string;
  notes: string;
  status: string;
  germination_pct: number;
  survival_pct: number;
  total_cost_inr: number;
  cost_per_healthy_transplant: number;
  days_since_sowing: number;
}

export interface CropProfile {
  slug: string;
  name: string;
  name_te: string;
  category: string;
  category_te: string;
  planting_method: "Nursery Pro-Tray" | "Direct Sowing" | string;
  planting_method_te: string;
  needs_trellis: boolean;
  days_to_germination: number;
  days_to_transplant: number | null;
  days_to_flowering: number;
  days_to_first_harvest: number;
  total_season_days: number;
  spacing_cm: string;
  plants_per_gunta: number;
  trays_per_gunta_104: number;
  basal_manure_kg_per_gunta: number;
  neem_cake_kg_per_gunta: number;
  trichoderma_g_per_gunta: number;
  vulnerabilities: string[];
  vulnerabilities_te: string[];
  recommended_recipes: string[];
}

export interface SeasonStageTemplate {
  stage: number;
  key: string;
  name: string;
  name_te: string;
  day_range: string;
  tasks: Array<{
    shift: string;
    category: string;
    priority_tag: string;
    title: string;
    title_te: string;
    description: string;
    description_te: string;
    lead_time_hours?: number;
    trellis_only?: boolean;
  }>;
}

export interface CropCycle {
  id: number;
  cycle_code: string;
  crop_slug: string;
  crop_name: string;
  crop_name_te: string;
  variety_name: string;
  parcel_id: number;
  parcel_name: string;
  batch_id: number | null;
  planting_method: string;
  area_guntas: number;
  plant_population: number;
  sowing_date: string;
  transplant_date: string | null;
  expected_first_harvest: string | null;
  current_stage: number;
  das: number;
  dat: number | null;
  status: string;
  notes: string;
}

export interface SoilPrepLog {
  id: number;
  parcel_id: number;
  crop_cycle_id: number | null;
  log_date: string;
  deep_ploughing_done: boolean;
  solarization_done: boolean;
  raised_bed_height_cm: number;
  drainage_ok: boolean;
  manure_type: string;
  manure_kg: number;
  neem_cake_kg: number;
  trichoderma_g: number;
  soil_ph: number;
  soil_moisture_status: string;
  notes: string;
  created_at?: string;
}

export interface FieldParcel {
  id: number;
  parcel_name: string;
  parcel_name_te: string;
  area_guntas: number;
  crop_slug?: string;
  variety_name: string;
  batch_id: number | null;
  transplant_date: string | null;
  irrigation_source: string;
  mulch_type: string;
  soil_type?: string;
  raised_bed_height_cm?: number;
  drainage_status?: string;
  plant_count: number;
  field_input_cost_inr: number;
  latitude: number;
  longitude: number;
  status: string;
  total_harvest_kg: number;
  yield_kg_per_gunta: number;
  total_revenue_inr: number;
  net_profit_inr: number;
  roi_pct: number;
}

export interface DailyTask {
  id: number;
  client_id?: string | null;
  title: string;
  title_te: string;
  description: string;
  description_te: string;
  task_date: string;
  shift: "morning" | "evening" | "anytime" | string;
  category: string;
  priority: "high" | "normal" | "low" | string;
  priority_tag?: "urgent_disease" | "land_prep" | "feeding" | "routine" | string;
  stage_number?: number;
  crop_slug?: string;
  crop_name?: string;
  step_key?: string;
  das?: string;
  parcel_name?: string;
  scale_unit?: "trays" | "guntas" | string;
  scale_value?: number;
  lead_time_hours: number;
  source: string;
  batch_id: number | null;
  parcel_id: number | null;
  crop_cycle_id?: number | null;
  recipe_id: number | null;
  completed: boolean;
  completed_at: string | null;
  voice_note: string;
}

export interface AlertItem {
  id: number;
  title: string;
  title_te: string;
  message: string;
  message_te: string;
  alert_type: string;
  severity: "high" | "moderate" | "info" | string;
  crop_slug?: string;
  parcel_id?: number | null;
  crop_cycle_id?: number | null;
  target_date: string;
  lead_hours: number;
  acknowledged: boolean;
  action_label: string;
  action_label_te: string;
}

export interface LeafScan {
  id: number;
  client_id?: string | null;
  batch_id: number | null;
  parcel_id: number | null;
  crop_slug?: string;
  detected_plant?: string;
  filename: string;
  scan_mode?: "leaf" | "tray" | string;
  scan_type?: "single_leaf" | "whole_tray_or_bed" | string;
  health_status?: "Healthy" | "Attention Needed" | "Critical" | string;
  predicted_class: string;
  predicted_class_te: string;
  meaning?: string;
  meaning_te?: string;
  confidence: number;
  severity: string;
  class_probabilities: Record<string, number>;
  tray_metrics?: TrayMetrics | null;
  organic_treatment: string[];
  organic_treatment_te: string[];
  chemical_treatment: string[];
  chemical_treatment_te: string[];
  nearby_risk_crops?: string[];
  dose_rate?: string;
  next_task?: string;
  next_task_te?: string;
  ai_provider?: "gemini-vision" | "local-fallback" | "offline-local" | string;
  ai_error?: string | null;
  gradcam_overlay_b64: string;
  original_thumb_b64: string;
  notes: string;
  task_added: boolean;
  created_at: string;
  isOfflineLocal?: boolean;
}

export interface StickyTrapLog {
  id: number;
  client_id?: string | null;
  parcel_id: number | null;
  log_date: string;
  trap_count: number;
  whitefly_count: number;
  thrips_count: number;
  mite_damage_score: number;
  notes: string;
}

export interface DiseaseRiskForecast {
  id: number;
  forecast_date: string;
  location_name: string;
  temp_max_c: number;
  temp_min_c: number;
  humidity_pct: number;
  rain_mm: number;
  leaf_wetness_hours: number;
  crop_age_days: number;
  whitefly_per_trap: number;
  thrips_per_trap: number;
  damping_off_score: number;
  damping_off_level: "Low" | "Moderate" | "High" | string;
  clcv_vector_score: number;
  clcv_vector_level: "Low" | "Moderate" | "High" | string;
  fungal_spot_score: number;
  fungal_spot_level: "Low" | "Moderate" | "High" | string;
  advisory: string;
  advisory_te: string;
  weather_source: string;
}

export interface RecipeIngredient {
  name: string;
  name_te: string;
  amount: number;
  unit: string;
}

export interface FertilizerRecipe {
  id: number;
  slug: string;
  name: string;
  name_te: string;
  stage_fit: string;
  stage_fit_te: string;
  fermentation_hours: number;
  base_unit_type: "trays" | "gunta" | string;
  base_unit_value: number;
  water_liters_per_base: number;
  dilution_ratio: string;
  dilution_ratio_te: string;
  ingredients: RecipeIngredient[];
  steps: string[];
  steps_te: string[];
  benefits: string;
  benefits_te: string;
  youtube_video_id: string;
  youtube_title: string;
  youtube_title_te: string;
  beneficial_crops?: string[];
}

export interface HarvestLog {
  id: number;
  client_id?: string | null;
  parcel_id: number;
  harvest_date: string;
  picking_number: number;
  weight_kg: number;
  grade: string;
  market_price_per_kg: number;
  revenue_inr: number;
  picking_cost_inr: number;
  notes: string;
}

export interface AnalyticsSummary {
  batches: Batch[];
  parcels: FieldParcel[];
  variety_comparison: Array<{
    variety_name: string;
    variety_name_te: string;
    trays: number;
    total_cavities: number;
    healthy_transplants: number;
    nursery_cost_inr: number;
    field_guntas: number;
    harvest_kg: number;
    revenue_inr: number;
    net_profit_inr: number;
    survival_pct: number;
    cost_per_transplant: number;
    yield_per_gunta_kg: number;
  }>;
  harvest_series: Array<{
    date: string;
    parcel_id: number;
    weight_kg: number;
    revenue_inr: number;
    price_per_kg: number;
  }>;
}

export interface PendingLeafScan {
  client_id: string;
  filename: string;
  dataUrl: string;
  batch_id: number | null;
  parcel_id: number | null;
  notes: string;
  created_at: string;
}

export interface FermentationTimer {
  slug: string;
  recipeName: string;
  recipeNameTe: string;
  startedAt: number;
  durationHours: number;
}
