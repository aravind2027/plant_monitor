from datetime import date, datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class BatchBase(BaseModel):
    batch_code: str
    variety_name: str
    variety_name_te: str = ""
    tray_count: int = 21
    cavities_per_tray: int = 104
    total_cavities: Optional[int] = None
    substrate_mix: str = "Cocopeat 60% : Vermicompost 25% : Perlite 15%"
    substrate_mix_te: str = "కోకోపీట్ 60% : వర్మీకంపోస్ట్ 25% : పెర్లైట్ 15%"
    sowing_date: date
    expected_transplant_date: Optional[date] = None
    actual_transplant_date: Optional[date] = None
    germinated_count: int = 0
    surviving_healthy_count: int = 0
    seed_cost_inr: float = 0.0
    media_tray_cost_inr: float = 0.0
    input_care_cost_inr: float = 0.0
    treatment_protocol: str = "Organic + Neem + Vermicompost Tea"
    notes: str = ""
    status: str = "nursery"


class BatchCreate(BatchBase):
    pass


class BatchUpdate(BaseModel):
    germinated_count: Optional[int] = None
    surviving_healthy_count: Optional[int] = None
    input_care_cost_inr: Optional[float] = None
    actual_transplant_date: Optional[date] = None
    status: Optional[str] = None
    notes: Optional[str] = None


class BatchOut(BatchBase):
    id: int
    total_cavities: int
    germination_pct: float = 0.0
    survival_pct: float = 0.0
    total_cost_inr: float = 0.0
    cost_per_healthy_transplant: float = 0.0
    days_since_sowing: int = 0

    model_config = {"from_attributes": True}


class FieldParcelBase(BaseModel):
    parcel_name: str
    parcel_name_te: str = ""
    area_guntas: float = 10.0
    crop_slug: str = "green-chilli"
    variety_name: str
    batch_id: Optional[int] = None
    transplant_date: Optional[date] = None
    irrigation_source: str = "Borewell Drip (4 LPH)"
    mulch_type: str = "Silver-Black Plastic Mulch + Non-Woven Cover"
    soil_type: str = "Red Sandy Loam"
    raised_bed_height_cm: float = 18.0
    drainage_status: str = "good"
    plant_count: int = 1000
    field_input_cost_inr: float = 0.0
    latitude: float = 16.3067
    longitude: float = 80.4365
    status: str = "active"


class FieldParcelCreate(FieldParcelBase):
    pass


class FieldParcelOut(FieldParcelBase):
    id: int
    total_harvest_kg: float = 0.0
    yield_kg_per_gunta: float = 0.0
    total_revenue_inr: float = 0.0
    net_profit_inr: float = 0.0
    roi_pct: float = 0.0

    model_config = {"from_attributes": True}


class CropCycleCreate(BaseModel):
    crop_slug: str
    variety_name: str = ""
    parcel_id: Optional[int] = None
    new_parcel_name: Optional[str] = None
    area_guntas: float = 5.0
    sowing_date: date
    soil_type: str = "Red Sandy Loam"
    irrigation_source: str = "Borewell Drip (4 LPH)"
    raised_bed_height_cm: float = 18.0
    manure_type: str = "Buffalo/Cow Dung"
    notes: str = ""


class CropCycleUpdate(BaseModel):
    current_stage: Optional[int] = None
    status: Optional[str] = None
    transplant_date: Optional[date] = None
    notes: Optional[str] = None


class CropCycleOut(BaseModel):
    id: int
    cycle_code: str
    crop_slug: str
    crop_name: str
    crop_name_te: str
    variety_name: str
    parcel_id: int
    parcel_name: str = ""
    batch_id: Optional[int] = None
    planting_method: str
    area_guntas: float
    plant_population: int
    sowing_date: date
    transplant_date: Optional[date] = None
    expected_first_harvest: Optional[date] = None
    current_stage: int
    das: int = 0
    dat: Optional[int] = None
    status: str
    notes: str

    model_config = {"from_attributes": True}


class SoilPrepLogCreate(BaseModel):
    parcel_id: int
    crop_cycle_id: Optional[int] = None
    log_date: date
    deep_ploughing_done: bool = False
    solarization_done: bool = False
    raised_bed_height_cm: float = 18.0
    drainage_ok: bool = True
    manure_type: str = "Buffalo/Cow Dung"
    manure_kg: float = 250.0
    neem_cake_kg: float = 5.0
    trichoderma_g: float = 50.0
    soil_ph: float = 6.5
    soil_moisture_status: str = "optimal"
    notes: str = ""


class SoilPrepLogOut(SoilPrepLogCreate):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}


class DailyTaskBase(BaseModel):
    client_id: Optional[str] = None
    title: str
    title_te: str = ""
    description: str = ""
    description_te: str = ""
    task_date: date
    shift: str = "morning"
    category: str = "irrigation"
    priority: str = "normal"
    priority_tag: str = "routine"
    stage_number: int = 2
    crop_slug: str = "green-chilli"
    crop_name: str = ""
    step_key: str = ""
    das: str = ""
    parcel_name: str = ""
    scale_unit: str = "guntas"
    scale_value: float = 10.0
    lead_time_hours: int = 0
    source: str = "manual"
    batch_id: Optional[int] = None
    parcel_id: Optional[int] = None
    crop_cycle_id: Optional[int] = None
    recipe_id: Optional[int] = None
    completed: bool = False
    voice_note: str = ""


class DailyTaskCreate(DailyTaskBase):
    pass


class DailyTaskUpdate(BaseModel):
    completed: Optional[bool] = None
    voice_note: Optional[str] = None
    shift: Optional[str] = None
    priority: Optional[str] = None


class DailyTaskOut(DailyTaskBase):
    id: int
    completed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class AlertOut(BaseModel):
    id: int
    title: str
    title_te: str
    message: str
    message_te: str
    alert_type: str
    severity: str
    crop_slug: str = "all"
    parcel_id: Optional[int] = None
    crop_cycle_id: Optional[int] = None
    target_date: date
    lead_hours: int
    acknowledged: bool
    action_label: str
    action_label_te: str

    model_config = {"from_attributes": True}


class StickyTrapCreate(BaseModel):
    client_id: Optional[str] = None
    parcel_id: Optional[int] = None
    log_date: date
    trap_count: int = 4
    whitefly_count: int = 0
    thrips_count: int = 0
    mite_damage_score: int = 0
    notes: str = ""


class StickyTrapOut(StickyTrapCreate):
    id: int

    model_config = {"from_attributes": True}


class DiseaseRiskForecastOut(BaseModel):
    id: int
    forecast_date: date
    location_name: str
    temp_max_c: float
    temp_min_c: float
    humidity_pct: float
    rain_mm: float
    leaf_wetness_hours: float
    crop_age_days: int
    whitefly_per_trap: float
    thrips_per_trap: float
    damping_off_score: float
    damping_off_level: str
    clcv_vector_score: float
    clcv_vector_level: str
    fungal_spot_score: float
    fungal_spot_level: str
    advisory: str
    advisory_te: str
    weather_source: str

    model_config = {"from_attributes": True}


class FertilizerRecipeOut(BaseModel):
    id: int
    slug: str
    name: str
    name_te: str
    stage_fit: str
    stage_fit_te: str
    fermentation_hours: int
    base_unit_type: str
    base_unit_value: float
    water_liters_per_base: float
    dilution_ratio: str
    dilution_ratio_te: str
    ingredients: List[Dict[str, Any]]
    steps: List[str]
    steps_te: List[str]
    benefits: str
    benefits_te: str
    youtube_video_id: str
    youtube_title: str
    youtube_title_te: str
    beneficial_crops: List[str] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class HarvestLogCreate(BaseModel):
    client_id: Optional[str] = None
    parcel_id: int
    harvest_date: date
    picking_number: int = 1
    weight_kg: float
    grade: str = "Grade A Green Chilli"
    market_price_per_kg: float = 42.0
    picking_cost_inr: float = 0.0
    notes: str = ""


class HarvestLogOut(HarvestLogCreate):
    id: int
    revenue_inr: float

    model_config = {"from_attributes": True}


class LeafScanOut(BaseModel):
    id: int
    client_id: Optional[str] = None
    batch_id: Optional[int] = None
    parcel_id: Optional[int] = None
    crop_slug: str = "green-chilli"
    detected_plant: str = ""
    filename: str
    scan_mode: str = "leaf"
    scan_type: str = "single_leaf"
    health_status: str = "Attention Needed"
    predicted_class: str
    predicted_class_te: str
    meaning: str = ""
    meaning_te: str = ""
    confidence: float
    severity: str
    class_probabilities: Dict[str, float]
    tray_metrics: Optional[Dict[str, Any]] = None
    organic_treatment: List[str]
    organic_treatment_te: List[str]
    chemical_treatment: List[str]
    chemical_treatment_te: List[str]
    nearby_risk_crops: List[str] = Field(default_factory=list)
    dose_rate: str = ""
    next_task: str = ""
    next_task_te: str = ""
    ai_provider: str = "local-fallback"
    ai_error: Optional[str] = None
    gradcam_overlay_b64: str
    original_thumb_b64: str
    notes: str
    task_added: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class OutbreakPredictRequest(BaseModel):
    latitude: float = 16.3067
    longitude: float = 80.4365
    location_name: str = "Guntur Chilli Belt, AP"
    crop_age_days: int = 22
    auto_create_tasks: bool = True


class SyncPayload(BaseModel):
    task_updates: List[Dict[str, Any]] = Field(default_factory=list)
    new_tasks: List[DailyTaskCreate] = Field(default_factory=list)
    new_traps: List[StickyTrapCreate] = Field(default_factory=list)
    new_harvests: List[HarvestLogCreate] = Field(default_factory=list)
