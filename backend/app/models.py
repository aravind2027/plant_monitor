from datetime import date, datetime
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from .database import Base


class Batch(Base):
    __tablename__ = "batches"

    id = Column(Integer, primary_key=True, index=True)
    batch_code = Column(String(64), unique=True, index=True, nullable=False)
    variety_name = Column(String(120), nullable=False)  # e.g., Sarpan Chilli-132, VNR-145
    variety_name_te = Column(String(160), nullable=False, default="")
    tray_count = Column(Integer, nullable=False, default=21)
    cavities_per_tray = Column(Integer, nullable=False, default=104)
    total_cavities = Column(Integer, nullable=False, default=2184)
    substrate_mix = Column(String(200), nullable=False, default="Cocopeat 60% : Vermicompost 25% : Perlite 15%")
    substrate_mix_te = Column(String(240), nullable=False, default="కోకోపీట్ 60% : వర్మీకంపోస్ట్ 25% : పెర్లైట్ 15%")
    sowing_date = Column(Date, nullable=False)
    expected_transplant_date = Column(Date, nullable=True)
    actual_transplant_date = Column(Date, nullable=True)
    germinated_count = Column(Integer, nullable=False, default=0)
    surviving_healthy_count = Column(Integer, nullable=False, default=0)
    seed_cost_inr = Column(Float, nullable=False, default=0.0)
    media_tray_cost_inr = Column(Float, nullable=False, default=0.0)
    input_care_cost_inr = Column(Float, nullable=False, default=0.0)
    treatment_protocol = Column(String(200), nullable=False, default="Organic + Neem + Vermicompost Tea")
    notes = Column(Text, nullable=False, default="")
    status = Column(String(40), nullable=False, default="nursery")  # nursery | hardening | transplanted | completed
    created_at = Column(DateTime, default=datetime.utcnow)

    parcels = relationship("FieldParcel", back_populates="batch")
    tasks = relationship("DailyTask", back_populates="batch")
    scans = relationship("LeafScan", back_populates="batch")


class FieldParcel(Base):
    __tablename__ = "field_parcels"

    id = Column(Integer, primary_key=True, index=True)
    parcel_name = Column(String(120), nullable=False)
    parcel_name_te = Column(String(160), nullable=False, default="")
    area_guntas = Column(Float, nullable=False, default=10.0)  # 1 Acre = 40 Guntas
    crop_slug = Column(String(60), nullable=False, default="green-chilli")
    variety_name = Column(String(120), nullable=False)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    transplant_date = Column(Date, nullable=True)
    irrigation_source = Column(String(100), nullable=False, default="Borewell Drip (4 LPH)")
    mulch_type = Column(String(100), nullable=False, default="Silver-Black Plastic Mulch + Non-Woven Cover")
    soil_type = Column(String(80), nullable=False, default="Red Sandy Loam")
    raised_bed_height_cm = Column(Float, nullable=False, default=18.0)
    drainage_status = Column(String(40), nullable=False, default="good")
    plant_count = Column(Integer, nullable=False, default=1000)
    field_input_cost_inr = Column(Float, nullable=False, default=0.0)
    latitude = Column(Float, nullable=False, default=16.3067)
    longitude = Column(Float, nullable=False, default=80.4365)
    status = Column(String(40), nullable=False, default="active")
    created_at = Column(DateTime, default=datetime.utcnow)

    batch = relationship("Batch", back_populates="parcels")
    crop_cycles = relationship("CropCycle", back_populates="parcel")
    soil_prep_logs = relationship("SoilPrepLog", back_populates="parcel")
    tasks = relationship("DailyTask", back_populates="parcel")
    sticky_traps = relationship("StickyTrapLog", back_populates="parcel")
    harvest_logs = relationship("HarvestLog", back_populates="parcel")
    scans = relationship("LeafScan", back_populates="parcel")


class CropCycle(Base):
    __tablename__ = "crop_cycles"

    id = Column(Integer, primary_key=True, index=True)
    cycle_code = Column(String(80), unique=True, index=True, nullable=False)
    crop_slug = Column(String(60), nullable=False, index=True)
    crop_name = Column(String(120), nullable=False)
    crop_name_te = Column(String(160), nullable=False, default="")
    variety_name = Column(String(120), nullable=False, default="")
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=False)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    planting_method = Column(String(60), nullable=False, default="Nursery Pro-Tray")
    area_guntas = Column(Float, nullable=False, default=5.0)
    plant_population = Column(Integer, nullable=False, default=1850)
    sowing_date = Column(Date, nullable=False)
    transplant_date = Column(Date, nullable=True)
    expected_first_harvest = Column(Date, nullable=True)
    current_stage = Column(Integer, nullable=False, default=1)  # 1..6
    status = Column(String(30), nullable=False, default="active")  # active | completed
    notes = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    parcel = relationship("FieldParcel", back_populates="crop_cycles")
    soil_prep_logs = relationship("SoilPrepLog", back_populates="crop_cycle")
    tasks = relationship("DailyTask", back_populates="crop_cycle")


class SoilPrepLog(Base):
    __tablename__ = "soil_prep_logs"

    id = Column(Integer, primary_key=True, index=True)
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=False)
    crop_cycle_id = Column(Integer, ForeignKey("crop_cycles.id"), nullable=True)
    log_date = Column(Date, nullable=False, index=True)
    deep_ploughing_done = Column(Boolean, nullable=False, default=False)
    solarization_done = Column(Boolean, nullable=False, default=False)
    raised_bed_height_cm = Column(Float, nullable=False, default=18.0)
    drainage_ok = Column(Boolean, nullable=False, default=True)
    manure_type = Column(String(60), nullable=False, default="Buffalo/Cow Dung")
    manure_kg = Column(Float, nullable=False, default=250.0)
    neem_cake_kg = Column(Float, nullable=False, default=5.0)
    trichoderma_g = Column(Float, nullable=False, default=50.0)
    soil_ph = Column(Float, nullable=False, default=6.5)
    soil_moisture_status = Column(String(50), nullable=False, default="optimal")  # dry | optimal | waterlogged
    notes = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    parcel = relationship("FieldParcel", back_populates="soil_prep_logs")
    crop_cycle = relationship("CropCycle", back_populates="soil_prep_logs")


class DailyTask(Base):
    __tablename__ = "daily_tasks"

    id = Column(Integer, primary_key=True, index=True)
    client_id = Column(String(100), unique=True, nullable=True, index=True)
    title = Column(String(200), nullable=False)
    title_te = Column(String(240), nullable=False, default="")
    description = Column(Text, nullable=False, default="")
    description_te = Column(Text, nullable=False, default="")
    task_date = Column(Date, nullable=False, index=True)
    shift = Column(String(20), nullable=False, default="morning")  # morning | evening | anytime
    category = Column(String(50), nullable=False, default="irrigation")  # irrigation | spray | fermentation | cover | trap | harvest | treatment
    priority = Column(String(20), nullable=False, default="normal")  # high | normal | low
    priority_tag = Column(String(40), nullable=False, default="routine")  # urgent_disease | land_prep | feeding | routine
    stage_number = Column(Integer, nullable=False, default=2)
    crop_slug = Column(String(60), nullable=False, default="green-chilli", index=True)
    crop_name = Column(String(120), nullable=False, default="")
    step_key = Column(String(80), nullable=False, default="")
    das = Column(String(40), nullable=False, default="")
    parcel_name = Column(String(160), nullable=False, default="")
    scale_unit = Column(String(20), nullable=False, default="guntas")  # trays | guntas
    scale_value = Column(Float, nullable=False, default=10.0)
    lead_time_hours = Column(Integer, nullable=False, default=0)  # e.g., 48 or 72h for fermentation prep
    source = Column(String(50), nullable=False, default="stage_engine")  # stage_engine | outbreak_forecast | diagnosis | fermentation | manual
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=True)
    crop_cycle_id = Column(Integer, ForeignKey("crop_cycles.id"), nullable=True)
    recipe_id = Column(Integer, ForeignKey("fertilizer_recipes.id"), nullable=True)
    completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime, nullable=True)
    voice_note = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    batch = relationship("Batch", back_populates="tasks")
    parcel = relationship("FieldParcel", back_populates="tasks")
    crop_cycle = relationship("CropCycle", back_populates="tasks")


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    title_te = Column(String(240), nullable=False, default="")
    message = Column(Text, nullable=False)
    message_te = Column(Text, nullable=False, default="")
    alert_type = Column(String(50), nullable=False, default="outbreak")  # outbreak | fermentation | weather | irrigation | root_rot
    severity = Column(String(20), nullable=False, default="high")  # high | moderate | info
    crop_slug = Column(String(60), nullable=False, default="all")
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=True)
    crop_cycle_id = Column(Integer, ForeignKey("crop_cycles.id"), nullable=True)
    target_date = Column(Date, nullable=False)
    lead_hours = Column(Integer, nullable=False, default=24)
    acknowledged = Column(Boolean, nullable=False, default=False)
    action_label = Column(String(100), nullable=False, default="View Tasks")
    action_label_te = Column(String(120), nullable=False, default="పనులు చూడండి")
    created_at = Column(DateTime, default=datetime.utcnow)


class LeafScan(Base):
    __tablename__ = "leaf_scans"

    id = Column(Integer, primary_key=True, index=True)
    client_id = Column(String(100), unique=True, nullable=True, index=True)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=True)
    crop_slug = Column(String(60), nullable=False, default="green-chilli")
    detected_plant = Column(String(140), nullable=False, default="")
    filename = Column(String(200), nullable=False, default="leaf_capture.jpg")
    scan_mode = Column(String(30), nullable=False, default="leaf")  # leaf | tray
    scan_type = Column(String(30), nullable=False, default="single_leaf")  # single_leaf | whole_tray_or_bed
    health_status = Column(String(40), nullable=False, default="Attention Needed")  # Healthy | Attention Needed | Critical
    predicted_class = Column(String(140), nullable=False)
    predicted_class_te = Column(String(180), nullable=False, default="")
    meaning = Column(Text, nullable=False, default="")
    meaning_te = Column(Text, nullable=False, default="")
    confidence = Column(Float, nullable=False)
    severity = Column(String(30), nullable=False)  # None | Low | Moderate | High | Critical
    class_probabilities = Column(JSON, nullable=False, default=dict)
    tray_metrics = Column(JSON, nullable=True, default=None)
    organic_treatment = Column(JSON, nullable=False, default=list)
    organic_treatment_te = Column(JSON, nullable=False, default=list)
    chemical_treatment = Column(JSON, nullable=False, default=list)
    chemical_treatment_te = Column(JSON, nullable=False, default=list)
    nearby_risk_crops = Column(JSON, nullable=False, default=list)
    dose_rate = Column(String(200), nullable=False, default="")
    next_task = Column(String(240), nullable=False, default="")
    next_task_te = Column(String(260), nullable=False, default="")
    ai_provider = Column(String(40), nullable=False, default="local-fallback")
    gradcam_overlay_b64 = Column(Text, nullable=False, default="")
    original_thumb_b64 = Column(Text, nullable=False, default="")
    notes = Column(Text, nullable=False, default="")
    task_added = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    batch = relationship("Batch", back_populates="scans")
    parcel = relationship("FieldParcel", back_populates="scans")


class StickyTrapLog(Base):
    __tablename__ = "sticky_trap_logs"

    id = Column(Integer, primary_key=True, index=True)
    client_id = Column(String(100), unique=True, nullable=True, index=True)
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=True)
    log_date = Column(Date, nullable=False, index=True)
    trap_count = Column(Integer, nullable=False, default=4)
    whitefly_count = Column(Integer, nullable=False, default=0)
    thrips_count = Column(Integer, nullable=False, default=0)
    mite_damage_score = Column(Integer, nullable=False, default=0)  # 0-10 visual score
    notes = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    parcel = relationship("FieldParcel", back_populates="sticky_traps")


class DiseaseRiskForecast(Base):
    __tablename__ = "disease_risk_forecasts"

    id = Column(Integer, primary_key=True, index=True)
    forecast_date = Column(Date, nullable=False, index=True)
    location_name = Column(String(120), nullable=False)
    temp_max_c = Column(Float, nullable=False)
    temp_min_c = Column(Float, nullable=False)
    humidity_pct = Column(Float, nullable=False)
    rain_mm = Column(Float, nullable=False)
    leaf_wetness_hours = Column(Float, nullable=False)
    crop_age_days = Column(Integer, nullable=False, default=22)
    whitefly_per_trap = Column(Float, nullable=False, default=3.0)
    thrips_per_trap = Column(Float, nullable=False, default=4.0)
    damping_off_score = Column(Float, nullable=False)
    damping_off_level = Column(String(20), nullable=False)  # Low | Moderate | High
    clcv_vector_score = Column(Float, nullable=False)
    clcv_vector_level = Column(String(20), nullable=False)
    fungal_spot_score = Column(Float, nullable=False)
    fungal_spot_level = Column(String(20), nullable=False)
    advisory = Column(Text, nullable=False, default="")
    advisory_te = Column(Text, nullable=False, default="")
    weather_source = Column(String(50), nullable=False, default="open-meteo")
    updated_at = Column(DateTime, default=datetime.utcnow)


class FertilizerRecipe(Base):
    __tablename__ = "fertilizer_recipes"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(80), unique=True, nullable=False)
    name = Column(String(160), nullable=False)
    name_te = Column(String(200), nullable=False)
    stage_fit = Column(String(120), nullable=False)
    stage_fit_te = Column(String(150), nullable=False)
    fermentation_hours = Column(Integer, nullable=False, default=48)
    base_unit_type = Column(String(30), nullable=False, default="trays")  # trays | gunta
    base_unit_value = Column(Float, nullable=False, default=10.0)  # e.g., per 10 trays or 1 gunta
    water_liters_per_base = Column(Float, nullable=False, default=10.0)
    dilution_ratio = Column(String(60), nullable=False, default="1:10 with water")
    dilution_ratio_te = Column(String(80), nullable=False, default="నీటితో 1:10 నిష్పత్తిలో కలపండి")
    ingredients = Column(JSON, nullable=False, default=list)  # [{name, name_te, amount, unit}]
    steps = Column(JSON, nullable=False, default=list)
    steps_te = Column(JSON, nullable=False, default=list)
    benefits = Column(Text, nullable=False, default="")
    benefits_te = Column(Text, nullable=False, default="")
    youtube_video_id = Column(String(40), nullable=False, default="")
    youtube_title = Column(String(200), nullable=False, default="")
    youtube_title_te = Column(String(220), nullable=False, default="")
    beneficial_crops = Column(JSON, nullable=False, default=list)


class HarvestLog(Base):
    __tablename__ = "harvest_logs"

    id = Column(Integer, primary_key=True, index=True)
    client_id = Column(String(100), unique=True, nullable=True, index=True)
    parcel_id = Column(Integer, ForeignKey("field_parcels.id"), nullable=False)
    harvest_date = Column(Date, nullable=False, index=True)
    picking_number = Column(Integer, nullable=False, default=1)
    weight_kg = Column(Float, nullable=False)
    grade = Column(String(40), nullable=False, default="Grade A Green Chilli")
    market_price_per_kg = Column(Float, nullable=False, default=42.0)
    revenue_inr = Column(Float, nullable=False, default=0.0)
    picking_cost_inr = Column(Float, nullable=False, default=0.0)
    notes = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    parcel = relationship("FieldParcel", back_populates="harvest_logs")
