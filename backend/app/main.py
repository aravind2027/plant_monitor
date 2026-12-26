import csv
import io
import os
import traceback
from contextlib import asynccontextmanager
from datetime import date, datetime
from pathlib import Path
from typing import List, Optional

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from .config import get_gemini_api_key, get_gemini_model, settings
from .database import Base, SessionLocal, engine, get_db
from .models import (
    Alert,
    Batch,
    CropCycle,
    DailyTask,
    DiseaseRiskForecast,
    FertilizerRecipe,
    FieldParcel,
    HarvestLog,
    LeafScan,
    SoilPrepLog,
    StickyTrapLog,
)
from .schemas import (
    AlertOut,
    BatchCreate,
    BatchOut,
    BatchUpdate,
    CropCycleCreate,
    CropCycleOut,
    CropCycleUpdate,
    DailyTaskCreate,
    DailyTaskOut,
    DailyTaskUpdate,
    DiseaseRiskForecastOut,
    FertilizerRecipeOut,
    FieldParcelCreate,
    FieldParcelOut,
    HarvestLogCreate,
    HarvestLogOut,
    LeafScanOut,
    OutbreakPredictRequest,
    SoilPrepLogCreate,
    SoilPrepLogOut,
    StickyTrapCreate,
    StickyTrapOut,
    SyncPayload,
)
from .seed import ensure_multi_crop_seeded, seed_initial_data
from .services.crop_catalog import (
    compute_cycle_stage,
    compute_expected_dates,
    get_crop,
    load_crops,
    load_season_templates,
)
from .services.gemini_vision import ask_plant_with_gemini, diagnose_with_gemini
from .services.leaf_classifier import get_leaf_classifier
from .services.outbreak_forecaster import get_forecaster
from .services.task_engine import generate_daily_tasks_and_alerts, generate_season_schedule_for_cycle
from .services.tray_analyzer import analyze_nursery_tray, is_likely_tray_overview

scheduler = BackgroundScheduler()


def scheduled_refresh_job():
    db = SessionLocal()
    try:
        latest_trap = db.query(StickyTrapLog).order_by(StickyTrapLog.log_date.desc()).first()
        wf = (latest_trap.whitefly_count / max(1, latest_trap.trap_count)) if latest_trap else 3.5
        th = (latest_trap.thrips_count / max(1, latest_trap.trap_count)) if latest_trap else 4.5
        batches = db.query(Batch).filter(Batch.status.in_(["nursery", "hardening"])).all()
        age = max([(date.today() - b.sowing_date).days for b in batches], default=21)
        forecaster = get_forecaster()
        rows = forecaster.score_7_days(
            settings.default_lat,
            settings.default_lon,
            settings.default_location_name,
            age,
            wf,
            th,
        )
        db.query(DiseaseRiskForecast).delete()
        for r in rows:
            db.add(DiseaseRiskForecast(**r))
        db.flush()
        generate_daily_tasks_and_alerts(db, date.today())
    except Exception:
        db.rollback()
    finally:
        db.close()


def _ensure_new_columns():
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    stmts = []

    def add_missing(table: str, col_defs: dict):
        if table not in tables:
            return
        existing = {c["name"] for c in insp.get_columns(table)}
        for col, ddl in col_defs.items():
            if col not in existing:
                stmts.append(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")

    add_missing("leaf_scans", {
        "scan_mode": "VARCHAR(30) NOT NULL DEFAULT 'leaf'",
        "scan_type": "VARCHAR(30) NOT NULL DEFAULT 'single_leaf'",
        "health_status": "VARCHAR(40) NOT NULL DEFAULT 'Attention Needed'",
        "meaning": "TEXT NOT NULL DEFAULT ''",
        "meaning_te": "TEXT NOT NULL DEFAULT ''",
        "tray_metrics": "JSON",
        "crop_slug": "VARCHAR(60) NOT NULL DEFAULT 'green-chilli'",
        "detected_plant": "VARCHAR(140) NOT NULL DEFAULT ''",
        "next_task": "VARCHAR(240) NOT NULL DEFAULT ''",
        "next_task_te": "VARCHAR(260) NOT NULL DEFAULT ''",
        "nearby_risk_crops": "JSON NOT NULL DEFAULT '[]'",
        "dose_rate": "VARCHAR(200) NOT NULL DEFAULT ''",
        "ai_provider": "VARCHAR(40) NOT NULL DEFAULT 'local-fallback'",
    })
    add_missing("field_parcels", {
        "crop_slug": "VARCHAR(60) NOT NULL DEFAULT 'green-chilli'",
        "soil_type": "VARCHAR(80) NOT NULL DEFAULT 'Red Sandy Loam'",
        "raised_bed_height_cm": "FLOAT NOT NULL DEFAULT 18.0",
        "drainage_status": "VARCHAR(40) NOT NULL DEFAULT 'good'",
    })
    add_missing("daily_tasks", {
        "priority_tag": "VARCHAR(40) NOT NULL DEFAULT 'routine'",
        "stage_number": "INTEGER NOT NULL DEFAULT 2",
        "crop_slug": "VARCHAR(60) NOT NULL DEFAULT 'green-chilli'",
        "crop_name": "VARCHAR(120) NOT NULL DEFAULT ''",
        "step_key": "VARCHAR(80) NOT NULL DEFAULT ''",
        "das": "VARCHAR(40) NOT NULL DEFAULT ''",
        "parcel_name": "VARCHAR(160) NOT NULL DEFAULT ''",
        "scale_unit": "VARCHAR(20) NOT NULL DEFAULT 'guntas'",
        "scale_value": "FLOAT NOT NULL DEFAULT 10.0",
        "crop_cycle_id": "INTEGER",
    })
    add_missing("alerts", {
        "crop_slug": "VARCHAR(60) NOT NULL DEFAULT 'all'",
        "parcel_id": "INTEGER",
        "crop_cycle_id": "INTEGER",
    })
    add_missing("fertilizer_recipes", {
        "beneficial_crops": "JSON NOT NULL DEFAULT '[]'",
    })

    if stmts:
        with engine.begin() as conn:
            for s in stmts:
                try:
                    conn.execute(text(s))
                except Exception as col_exc:
                    print(f"[DB Migration] Skipping '{s}': {col_exc}")


def _json_error_response(exc: Exception, status_code: int = 500) -> JSONResponse:
    traceback.print_exc()
    return JSONResponse(
        status_code=status_code,
        content={
            "error": str(exc),
            "type": type(exc).__name__,
            "detail": str(exc),
        },
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_new_columns()
    db = SessionLocal()
    try:
        seed_initial_data(db)
        ensure_multi_crop_seeded(db)
        banana = db.query(FertilizerRecipe).filter(FertilizerRecipe.slug == "banana-peel-potassium").first()
        if banana and banana.youtube_video_id != "QgNf8QoBttI":
            banana.youtube_video_id = "QgNf8QoBttI"
            db.commit()
    finally:
        db.close()

    # Warm up AI models cleanly
    get_leaf_classifier()
    get_forecaster()

    scheduler.add_job(scheduled_refresh_job, "interval", hours=6, id="refresh_weather_tasks", replace_existing=True)
    scheduler.start()
    try:
        yield
    finally:
        if scheduler.running:
            scheduler.shutdown(wait=False)


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()] or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*", "X-Gemini-Api-Key", "Content-Type", "Authorization"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    tb = traceback.format_exc()
    print(tb)
    return JSONResponse(
        status_code=500,
        content={
            "error": f"{type(exc).__name__}: {str(exc)}",
            "type": type(exc).__name__,
            "detail": str(exc),
        },
    )


def _batch_to_out(b: Batch) -> BatchOut:
    total_cav = b.total_cavities or (b.tray_count * b.cavities_per_tray)
    germ_pct = round((b.germinated_count / max(1, total_cav)) * 100.0, 1)
    surv_pct = round((b.surviving_healthy_count / max(1, total_cav)) * 100.0, 1)
    total_cost = round(b.seed_cost_inr + b.media_tray_cost_inr + b.input_care_cost_inr, 2)
    cost_per_plant = round(total_cost / max(1, b.surviving_healthy_count), 2)
    days_since = max(0, (date.today() - b.sowing_date).days)
    return BatchOut(
        id=b.id,
        batch_code=b.batch_code,
        variety_name=b.variety_name,
        variety_name_te=b.variety_name_te,
        tray_count=b.tray_count,
        cavities_per_tray=b.cavities_per_tray,
        total_cavities=total_cav,
        substrate_mix=b.substrate_mix,
        substrate_mix_te=b.substrate_mix_te,
        sowing_date=b.sowing_date,
        expected_transplant_date=b.expected_transplant_date,
        actual_transplant_date=b.actual_transplant_date,
        germinated_count=b.germinated_count,
        surviving_healthy_count=b.surviving_healthy_count,
        seed_cost_inr=b.seed_cost_inr,
        media_tray_cost_inr=b.media_tray_cost_inr,
        input_care_cost_inr=b.input_care_cost_inr,
        treatment_protocol=b.treatment_protocol,
        notes=b.notes,
        status=b.status,
        germination_pct=germ_pct,
        survival_pct=surv_pct,
        total_cost_inr=total_cost,
        cost_per_healthy_transplant=cost_per_plant,
        days_since_sowing=days_since,
    )


def _parcel_to_out(p: FieldParcel, db: Session) -> FieldParcelOut:
    logs = db.query(HarvestLog).filter(HarvestLog.parcel_id == p.id).all()
    total_kg = round(sum(l.weight_kg for l in logs), 1)
    total_rev = round(sum(l.revenue_inr for l in logs), 2)
    total_pick_cost = round(sum(l.picking_cost_inr for l in logs), 2)
    batch_cost = 0.0
    if p.batch_id:
        b = db.query(Batch).filter(Batch.id == p.batch_id).first()
        if b:
            batch_cost = b.seed_cost_inr + b.media_tray_cost_inr + b.input_care_cost_inr
    total_expense = p.field_input_cost_inr + total_pick_cost + batch_cost
    net_profit = round(total_rev - total_expense, 2)
    roi_pct = round((net_profit / max(1.0, total_expense)) * 100.0, 1)
    yield_per_gunta = round(total_kg / max(0.1, p.area_guntas), 1)
    return FieldParcelOut(
        id=p.id,
        parcel_name=p.parcel_name,
        parcel_name_te=p.parcel_name_te,
        area_guntas=p.area_guntas,
        variety_name=p.variety_name,
        batch_id=p.batch_id,
        transplant_date=p.transplant_date,
        irrigation_source=p.irrigation_source,
        mulch_type=p.mulch_type,
        plant_count=p.plant_count,
        field_input_cost_inr=p.field_input_cost_inr,
        latitude=p.latitude,
        longitude=p.longitude,
        status=p.status,
        total_harvest_kg=total_kg,
        yield_kg_per_gunta=yield_per_gunta,
        total_revenue_inr=total_rev,
        net_profit_inr=net_profit,
        roi_pct=roi_pct,
    )


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "AgriSeason AI",
        "timestamp": datetime.utcnow().isoformat(),
        "gemini_configured": bool(get_gemini_api_key()),
        "gemini_model": get_gemini_model(),
    }


class GeminiKeyPayload(BaseModel):
    gemini_api_key: str = ""


@app.post("/api/settings/gemini-key")
def save_gemini_key(payload: GeminiKeyPayload):
    key = (payload.gemini_api_key or "").strip()
    settings.gemini_api_key = key
    os.environ["GEMINI_API_KEY"] = key
    env_path = Path(__file__).resolve().parent.parent / ".env"
    try:
        lines: List[str] = []
        if env_path.exists():
            lines = [
                ln for ln in env_path.read_text(encoding="utf-8").splitlines()
                if not ln.startswith("GEMINI_API_KEY=")
            ]
        lines.append(f"GEMINI_API_KEY={key}")
        env_path.write_text("\n".join(lines).strip() + "\n", encoding="utf-8")
    except Exception:
        pass
    return {
        "gemini_configured": bool(get_gemini_api_key()),
        "gemini_model": get_gemini_model(),
    }


@app.get("/api/dashboard")
def get_dashboard(db: Session = Depends(get_db)):
    today = date.today()
    tasks = db.query(DailyTask).filter(DailyTask.task_date == today).order_by(DailyTask.completed.asc(), DailyTask.priority.asc()).all()
    alerts = db.query(Alert).filter(Alert.acknowledged == False).order_by(Alert.target_date.asc()).all()
    forecasts = db.query(DiseaseRiskForecast).order_by(DiseaseRiskForecast.forecast_date.asc()).limit(7).all()
    batches = [_batch_to_out(b) for b in db.query(Batch).all()]
    parcels = [_parcel_to_out(p, db) for p in db.query(FieldParcel).all()]
    scans = db.query(LeafScan).order_by(LeafScan.created_at.desc()).limit(5).all()
    return {
        "today": today.isoformat(),
        "tasks_total": len(tasks),
        "tasks_completed": sum(1 for t in tasks if t.completed),
        "alerts": [AlertOut.model_validate(a) for a in alerts],
        "forecasts": [DiseaseRiskForecastOut.model_validate(f) for f in forecasts],
        "batches": batches,
        "parcels": parcels,
        "recent_scans": [LeafScanOut.model_validate(s) for s in scans],
    }


# ---------- AI Vision Leaf & Seedling Diagnosis ----------
@app.post("/api/predict/leaf", response_model=LeafScanOut)
async def predict_leaf(
    file: Optional[UploadFile] = File(None),
    question: str = Form(""),
    scan_mode: str = Form("auto"),
    crop_slug: str = Form("green-chilli"),
    das_stage: str = Form(""),
    lang: str = Form("en"),
    batch_id: Optional[int] = Form(None),
    parcel_id: Optional[int] = Form(None),
    client_id: Optional[str] = Form(None),
    notes: str = Form(""),
    x_gemini_api_key: Optional[str] = Header(default=None, alias="X-Gemini-Api-Key"),
    db: Session = Depends(get_db),
):
    try:
        if client_id:
            existing = db.query(LeafScan).filter(LeafScan.client_id == client_id).first()
            if existing:
                return existing

        raw = await file.read() if file is not None else b""
        prompt_text = (question or notes or "").strip()
        if not raw:
            if prompt_text:
                return await _execute_ask_plant(
                    payload=AskPlantRequest(
                        question=prompt_text,
                        crop_slug=crop_slug or "auto",
                        das_stage=das_stage,
                        lang=lang or "en",
                        batch_id=batch_id,
                        parcel_id=parcel_id,
                    ),
                    x_gemini_api_key=x_gemini_api_key,
                    db=db,
                )
            return JSONResponse(
                status_code=400,
                content={
                    "error": "No image file or plant question was provided.",
                    "type": "ValidationError",
                    "detail": "No image file or plant question was provided.",
                },
            )

        effective_slug = "green-chilli" if (not crop_slug or crop_slug == "auto") else crop_slug
        crop_info = get_crop(effective_slug)
        crop_name = crop_info["name"] if crop_info else effective_slug
        fname = (file.filename if file else None) or "leaf_capture.jpg"
        mode_norm = (scan_mode or "auto").strip().lower()
        effective_key = get_gemini_api_key(x_gemini_api_key)
        if not effective_key:
            return JSONResponse(
                status_code=401,
                content={
                    "error": "Please enter your free Gemini API key in Settings to use live AI scanning.",
                    "detail": "Please enter your free Gemini API key in Settings to use live AI scanning.",
                    "type": "MissingGeminiApiKey",
                },
            )

        result = None
        gemini_error: Optional[str] = None
        try:
            result = await diagnose_with_gemini(
                image_bytes=raw,
                filename=fname,
                crop_name=crop_name if crop_slug != "auto" else "Auto-Identified Crop",
                crop_slug=crop_slug or "auto",
                das_stage=das_stage,
                scan_mode=mode_norm,
                lang=lang or "en",
                api_key_override=effective_key,
            )
        except Exception as gemini_exc:
            traceback.print_exc()
            gemini_error = str(gemini_exc)
            print(f"[Gemini Vision] Falling back to local classifier/tray analyzer: {gemini_error}")
            result = None

        if result is None:
            try:
                use_tray = mode_norm == "tray" or (mode_norm == "auto" and is_likely_tray_overview(raw, fname))
                if use_tray:
                    result = analyze_nursery_tray(raw, hint_filename=fname)
                    result["scan_type"] = "whole_tray_or_bed"
                else:
                    classifier = get_leaf_classifier()
                    result = classifier.predict(raw, hint_filename=fname, crop_slug=effective_slug)
                    result["scan_type"] = "single_leaf"

                result["detected_plant"] = crop_name

                sev = result.get("severity", "Moderate")
                result["health_status"] = (
                    "Healthy"
                    if sev in ("None", "Low")
                    else "Critical"
                    if sev == "Critical"
                    else "Attention Needed"
                )
                org_steps = result.get("organic_treatment") or []
                org_te_steps = result.get("organic_treatment_te") or []
                result["next_task"] = (
                    f"{crop_name}: {result['predicted_class']} — {org_steps[0][:75]}"
                    if org_steps
                    else f"Inspect {crop_name}: {result['predicted_class']}"
                )
                result["next_task_te"] = (
                    f"{result['predicted_class_te']}: {org_te_steps[0][:75]}"
                    if org_te_steps
                    else result["predicted_class_te"]
                )
                chem_steps = result.get("chemical_treatment") or []
                result["dose_rate"] = chem_steps[0] if chem_steps and result.get("severity") != "None" else ""
                result["nearby_risk_crops"] = (
                    []
                    if result.get("severity") in ("None", "Low")
                    else ["Tomato", "Brinjal"]
                    if crop_slug in ("green-chilli", "tomato", "brinjal")
                    else ["Bitter Gourd", "Bottle Gourd", "Ridge Gourd"]
                    if crop_slug in ("cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd")
                    else ["Corn (Maize)", "Green Chilli"]
                    if crop_slug == "paddy"
                    else ["Green Chilli", "Chikkudu"]
                    if crop_slug == "corn"
                    else ["Spinach", "Amaranthus"]
                )
                result["ai_provider"] = "local-fallback"
            except Exception as exc:
                return _json_error_response(exc, status_code=400)

        scan = LeafScan(
            client_id=client_id,
            batch_id=batch_id,
            parcel_id=parcel_id,
            crop_slug=effective_slug,
            detected_plant=result.get("detected_plant", crop_name),
            filename=fname,
            scan_mode=result.get("scan_mode", "leaf"),
            scan_type=result.get("scan_type", "single_leaf"),
            health_status=result.get("health_status", "Attention Needed"),
            predicted_class=result["predicted_class"],
            predicted_class_te=result["predicted_class_te"],
            meaning=result.get("meaning", ""),
            meaning_te=result.get("meaning_te", ""),
            confidence=result["confidence"],
            severity=result["severity"],
            class_probabilities=result["class_probabilities"],
            tray_metrics=result.get("tray_metrics"),
            organic_treatment=result["organic_treatment"],
            organic_treatment_te=result["organic_treatment_te"],
            chemical_treatment=result["chemical_treatment"],
            chemical_treatment_te=result["chemical_treatment_te"],
            nearby_risk_crops=result.get("nearby_risk_crops") or [],
            dose_rate=result.get("dose_rate", ""),
            next_task=result.get("next_task", ""),
            next_task_te=result.get("next_task_te", ""),
            ai_provider=result.get("ai_provider", "local-fallback"),
            gradcam_overlay_b64=result["gradcam_overlay_b64"],
            original_thumb_b64=result["original_thumb_b64"],
            notes=notes,
        )
        db.add(scan)
        db.commit()
        db.refresh(scan)
        out = LeafScanOut.model_validate(scan)
        out.ai_error = gemini_error
        return out
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        return _json_error_response(exc, status_code=500)


class AskPlantRequest(BaseModel):
    question: str
    crop_slug: str = "auto"
    das_stage: str = ""
    lang: str = "en"
    weather_summary: str = ""
    batch_id: Optional[int] = None
    parcel_id: Optional[int] = None


def _local_plant_qa_fallback(question: str, crop_name: str, weather_str: str, lang: str) -> dict:
    q = (question or "").lower()
    is_te = (lang or "").startswith("te")
    if "curl" in q or "bitter" in q or "ముడత" in q or "తామర" in q or "thrips" in q or "whitefl" in q:
        return {
            "detected_plant": "Bitter Gourd / Green Chilli" if "bitter" in q else crop_name,
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Critical",
            "predicted_class": "Thrips / Whitefly Leaf Curl Vector Pressure" if not is_te else "తామర / తెల్లదోమ ఆకు ముడత ప్రమాదం",
            "predicted_class_te": "తామర / తెల్లదోమ ఆకు ముడత ప్రమాదం",
            "meaning": "Sap-sucking whiteflies and thrips transmit Leaf Curl Virus and warp tender shoots." if not is_te else "తెల్లదోమ & తామర పురుగులు రసం పీల్చి ఆకు ముడత వైరస్‌ను వ్యాప్తి చేస్తాయి.",
            "meaning_te": "తెల్లదోమ & తామర పురుగులు రసం పీల్చి ఆకు ముడత వైరస్‌ను వ్యాప్తి చేస్తాయి.",
            "severity": "Critical",
            "confidence": 85.0,
            "organic_treatment": [
                "Neem Oil 1500 PPM (Nimbecidine): Mix 3–5 ml per Litre water",
                "Spray leaf undersides in cool evening hours",
                "Hang 4–6 yellow/blue sticky traps per Gunta",
            ] if not is_te else [
                "నింబిసిడిన్ 300/1500 PPM వేప నూనె: లీటర్ నీటికి 3–5 మి.లీ కలపండి",
                "సాయంత్రం ఆకుల అడుగున పిచికారీ చేయండి",
                "గుంటకు 4–6 పసుపు/నీలం జిగురు అట్టలు కట్టండి",
            ],
            "chemical_treatment": ["Imidacloprid 17.8% SL (Confidor) — 0.3 ml/L foliar spray or Spinosad 0.3 ml/L"],
            "dose_rate": "3–5 ml/L Neem Oil (or 0.3 ml/L Imidacloprid) evening leaf-underside spray",
            "nearby_risk_crops": ["Tomato", "Brinjal", "Cucumber"],
            "next_task": "Spray Nimbecidine 5 ml/L & inspect yellow sticky traps",
            "next_task_te": "నింబిసిడిన్ 5 మి.లీ/లీ పిచికారీ చేసి జిగురు అట్టలు చూడండి",
        }
    if "damping" in q or "root rot" in q or "nursery" in q or "నారుకుళ్ళు" in q:
        return {
            "detected_plant": "Pro-Tray Nursery Seedlings",
            "scan_mode": "tray",
            "scan_type": "whole_tray_or_bed",
            "health_status": "Critical",
            "predicted_class": "Nursery Damping-Off & Root Rot Prevention" if not is_te else "నారుకుళ్ళు & వేరు కుళ్ళు నివారణ",
            "predicted_class_te": "నారుకుళ్ళు & వేరు కుళ్ళు నివారణ",
            "meaning": "Excess evening misting and stagnant moisture invite Pythium/Phytophthora collar rot." if not is_te else "సాయంత్రం అధిక తేమ & నీరు నిలవడం వల్ల పైథియం నారుకుళ్ళు వస్తుంది.",
            "meaning_te": "సాయంత్రం అధిక తేమ & నీరు నిలవడం వల్ల పైథియం నారుకుళ్ళు వస్తుంది.",
            "severity": "Critical",
            "confidence": 88.0,
            "organic_treatment": [
                "Trichoderma viride + Onion/Garlic Rinse: Stop evening watering immediately",
                "Mix Trichoderma viride 5 g/L or Onion-Garlic rinse 1:5",
                "Drench 100 ml per pro-tray root zone & dust dry wood ash",
            ],
            "chemical_treatment": ["Metalaxyl-M 4% + Mancozeb 64% WP (Ridomil Gold) — 2 g/L drench"],
            "dose_rate": "5 g/L Trichoderma (or 2 g/L Ridomil Gold) collar drench",
            "nearby_risk_crops": ["Tomato", "Brinjal", "Marigold"],
            "next_task": "Cut evening mist & drench Trichoderma 5 g/L",
            "next_task_te": "సాయంత్రం తుంపర ఆపి ట్రైకోడెర్మా 5 గ్రా/లీ పోయండి",
        }
    if "trichoderma" in q or "19:19" in q or "npk" in q or "per litre" in q:
        return {
            "detected_plant": crop_name,
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Healthy",
            "predicted_class": "Exact Nursery & Field Dilution Rates",
            "predicted_class_te": "సరైన ట్రైకోడెర్మా & 19:19:19 మోతాదు",
            "meaning": "Standard smallholder dosing per Litre prevents root burn and maximizes uptake.",
            "meaning_te": "లీటర్‌కు సరైన మోతాదు వాడటం వల్ల వేర్లు కాలకుండా బలంగా పెరుగుతాయి.",
            "severity": "Moderate",
            "confidence": 92.0,
            "organic_treatment": [
                "Trichoderma viride Bio-Drench: Mix 5 g per Litre clean water",
                "Pour 100–150 ml per planting hole or tray collar",
                "For 21 trays NPK: dissolve 10 g SPIC 19:19:19 in 4 L water (2.5 g/L)",
            ],
            "chemical_treatment": ["SPIC NPK 19:19:19 — 2.5 g/L foliar mist + clean water rinse"],
            "dose_rate": "Trichoderma 5 g/L drench | SPIC NPK 19:19:19 @ 2.5 g/L mist",
            "nearby_risk_crops": ["Green Chilli", "Tomato"],
            "next_task": "Mix 5 g/L Trichoderma or 2.5 g/L NPK 19:19:19",
            "next_task_te": "5 గ్రా/లీ ట్రైకోడెర్మా లేదా 2.5 గ్రా/లీ 19:19:19 కలపండి",
        }
    if "banana" in q or "ash" in q or "fertilizer" in q:
        return {
            "detected_plant": crop_name,
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Attention Needed",
            "predicted_class": "Banana Peel Potassium + Chulha Wood Ash Mix",
            "predicted_class_te": "అరటి తొక్కల పొటాషియం + పొయ్యి బూడిద తయారీ",
            "meaning": "Supplies bio-available Potassium & Silica for sturdy stems and flower retention.",
            "meaning_te": "కాండం గట్టిపడటానికి & పూత నిలవడానికి సహజ పొటాషియం అందిస్తుంది.",
            "severity": "Moderate",
            "confidence": 90.0,
            "organic_treatment": [
                "Banana Peel + Wood Ash Tea: Chop 500 g peels + 50 g jaggery in 5 L water for 48h",
                "Soak 250 g sieved hardwood ash separately for 24h & decant clear water",
                "Dilute 1:10 (100 ml/L) and spray/drench early morning",
            ],
            "chemical_treatment": ["No chemical needed (or 00:52:34 @ 5 g/L at flowering)"],
            "dose_rate": "1:10 dilution (100 ml/L water) morning spray or root drench",
            "nearby_risk_crops": ["Tomato", "Gourds"],
            "next_task": "Start 48h Banana Peel & Wood Ash fermentation",
            "next_task_te": "48గం అరటి తొక్కలు & పొయ్యి బూడిద నానబెట్టడం ప్రారంభించండి",
        }
    if "safe" in q or "near" in q or "companion" in q or "barrier" in q:
        return {
            "detected_plant": crop_name,
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Attention Needed",
            "predicted_class": "Safe Neighbor & Barrier Crops Plan",
            "predicted_class_te": "సమీపంలో వేసుకోవడానికి సురక్షిత పంటలు",
            "meaning": "Avoid planting same-family crops (Solanaceae/Cucurbits) beside infected plots; plant tall barriers.",
            "meaning_te": "ఒకే జాతి పంటలను పక్కపక్కనే వేయకుండా మొక్కజొన్న/జొన్న రక్షణ వరుసలు వేయండి.",
            "severity": "Moderate",
            "confidence": 89.0,
            "organic_treatment": [
                "Barrier & Non-Host Rotation: Sow 2–4 border rows of Maize/Jowar",
                "Use Marigold trap borders or Cowpea/Beans nitrogen intercrop",
                "Keep Tomato, Brinjal & Chilli separated if CLCV/Wilt is active",
            ],
            "chemical_treatment": ["Spray Nimbecidine 5 ml/L on border rows to block migrating vectors"],
            "dose_rate": "2–4 Maize/Jowar border rows + Marigold perimeter",
            "nearby_risk_crops": ["Tomato", "Brinjal", "Cucumber"],
            "next_task": "Sow Maize/Jowar or Marigold barrier border rows",
            "next_task_te": "సరిహద్దులో మొక్కజొన్న/బంతి రక్షణ వరుసలు విత్తండి",
        }
    if "weather" in q or "blast" in q or "blight" in q or "humid" in q:
        return {
            "detected_plant": "Paddy / Vegetables",
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Attention Needed",
            "predicted_class": "Weather-Based Fungal Blight & Blast Check",
            "predicted_class_te": "నేటి వాతావరణంలో ఫంగస్ / అగ్గి తెగులు అంచనా",
            "meaning": f"Live forecast ({weather_str or 'Peddapalli profile'}): >80% RH & rain trigger fungal spores.",
            "meaning_te": f"నేటి వాతావరణం ({weather_str or 'పెద్దపల్లి'}): 80% పైగా తేమ ఉంటే ఫంగస్ & అగ్గి తెగులు పెరుగుతాయి.",
            "severity": "High",
            "confidence": 87.0,
            "organic_treatment": [
                "Onion/Garlic Skin Rinse + Pseudomonas: Cut evening watering & clear drainage furrows",
                "Spray Onion/Garlic antifungal rinse (1:5) or Trichoderma 5 g/L",
                "For Paddy Blast (>85% RH): spray after 4 PM only",
            ],
            "chemical_treatment": ["Paddy Blast: Tricyclazole 0.6 g/L | Blight: Azoxystrobin+Difenoconazole 1 ml/L"],
            "dose_rate": "5 g/L Trichoderma (or Tricyclazole 0.6 g/L post-4 PM)",
            "nearby_risk_crops": ["Paddy (Rice)", "Tomato", "Cucumber"],
            "next_task": "Clear drainage furrows & schedule preventive evening bio-spray",
            "next_task_te": "డ్రైనేజీ కాలువలు శుభ్రం చేసి నివారణ పిచికారీ చేయండి",
        }
    if "whorl" in q or "dekalb" in q or "9217" in q or "maize" in q or "corn" in q:
        return {
            "detected_plant": "Corn (Maize — Hybrid e.g. Dekalb DKC 9217)",
            "scan_mode": "leaf",
            "scan_type": "single_leaf",
            "health_status": "Critical",
            "predicted_class": "Maize Fall Armyworm (FAW) Whorl Infestation",
            "predicted_class_te": "మొక్కజొన్న కత్తెర పురుగు (FAW) సుడి నష్టం",
            "meaning": "Fall Armyworm larvae feed inside central leaf whorls leaving ragged holes and sawdust frass.",
            "meaning_te": "కత్తెర పురుగు లార్వా లేత సుడిని తినడం వల్ల ఆకులపై రంధ్రాలు మరియు పొట్టు ఏర్పడుతుంది.",
            "severity": "Critical",
            "confidence": 91.0,
            "organic_treatment": [
                "Nimbecidine 300 PPM Whorl Spray: Mix 5 ml per Litre water",
                "Direct sprayer nozzle straight into central maize whorls",
                "Apply a pinch of dry fine sand + chulha wood ash in damaged whorls",
            ],
            "chemical_treatment": ["Emamectin Benzoate 5% SG (Proclaim) — 0.4 g/L whorl spray"],
            "dose_rate": "5 ml/L Nimbecidine (or 0.4 g/L Emamectin) directly into central whorl",
            "nearby_risk_crops": ["Paddy (Rice)", "Sorghum"],
            "next_task": "Spray Nimbecidine 5 ml/L into Maize central whorls",
            "next_task_te": "మొక్కజొన్న సుడిలో నింబిసిడిన్ 5 మి.లీ/లీ పిచికారీ చేయండి",
        }
    return {
        "detected_plant": crop_name,
        "scan_mode": "leaf",
        "scan_type": "single_leaf",
        "health_status": "Attention Needed",
        "predicted_class": f"Agronomy Advisory: {question[:65]}",
        "predicted_class_te": f"వ్యవసాయ సలహా: {question[:65]}",
        "meaning": f"Field guidance for {crop_name} ({weather_str or 'Peddapalli, Telangana'}): inspect leaf undersides & root collar moisture.",
        "meaning_te": f"{crop_name} పంట సలహా: ఆకుల అడుగు భాగాన్ని మరియు వేర్ల తేమను పరిశీలించండి.",
        "severity": "Moderate",
        "confidence": 82.0,
        "organic_treatment": [
            "Neem Oil + Compost Tea: Inspect underside of affected leaves early morning",
            "Spray Neem Oil 1500 ppm @ 3 ml/L as preventive shield",
            "Keep raised-bed drainage clear and apply Vermicompost tea (1:10)",
        ],
        "chemical_treatment": ["Consult targeted rescue only if >10% plants show spread"],
        "dose_rate": "3 ml/L Neem Oil morning/evening foliar mist",
        "nearby_risk_crops": ["Tomato", "Green Chilli"],
        "next_task": f"Inspect {crop_name} & apply Neem Oil 3 ml/L",
        "next_task_te": f"{crop_name} పంటను పరిశీలించి వేప నూనె 3 మి.లీ/లీ పిచికారీ చేయండి",
    }


async def _execute_ask_plant(
    payload: AskPlantRequest,
    x_gemini_api_key: Optional[str],
    db: Session,
):
    if not (payload.question or "").strip():
        return JSONResponse(
            status_code=400,
            content={
                "error": "Please enter a plant question.",
                "type": "ValidationError",
                "detail": "Please enter a plant question.",
            },
        )

    effective_slug = "green-chilli" if (not payload.crop_slug or payload.crop_slug == "auto") else payload.crop_slug
    crop_info = get_crop(effective_slug)
    crop_name = crop_info["name"] if crop_info else "Field Crop"

    fc_today = db.query(DiseaseRiskForecast).order_by(DiseaseRiskForecast.forecast_date.asc()).first()
    weather_ctx = payload.weather_summary
    if not weather_ctx and fc_today:
        weather_ctx = (
            f"{fc_today.temp_max_c}C max, {fc_today.humidity_pct}% RH, "
            f"{fc_today.rain_mm}mm rain ({fc_today.location_name})"
        )

    effective_key = get_gemini_api_key(x_gemini_api_key)
    if not effective_key:
        return JSONResponse(
            status_code=401,
            content={
                "error": "Please enter your free Gemini API key in Settings to use live AI scanning.",
                "detail": "Please enter your free Gemini API key in Settings to use live AI scanning.",
                "type": "MissingGeminiApiKey",
            },
        )

    result = None
    ai_err: Optional[str] = None

    try:
        result = await ask_plant_with_gemini(
            question=payload.question,
            crop_name=crop_name if payload.crop_slug != "auto" else "Auto-Identified Crop",
            das_stage=payload.das_stage,
            lang=payload.lang,
            weather_summary=weather_ctx,
            api_key_override=effective_key,
        )
    except Exception as exc:
        traceback.print_exc()
        ai_err = str(exc)
        print(f"[Gemini Ask Plant] Falling back locally: {ai_err}")

    if result is None:
        fb = _local_plant_qa_fallback(payload.question, crop_name, weather_ctx, payload.lang)
        result = {
            **fb,
            "class_probabilities": {fb["predicted_class"]: fb["confidence"]},
            "tray_metrics": None,
            "organic_treatment_te": fb["organic_treatment"],
            "chemical_treatment_te": fb["chemical_treatment"],
            "ai_provider": "local-fallback",
            "gradcam_overlay_b64": "",
            "original_thumb_b64": "",
        }

    scan = LeafScan(
        batch_id=payload.batch_id,
        parcel_id=payload.parcel_id,
        crop_slug=effective_slug,
        detected_plant=result.get("detected_plant", crop_name),
        filename="ai_question",
        scan_mode=result.get("scan_mode", "leaf"),
        scan_type=result.get("scan_type", "single_leaf"),
        health_status=result.get("health_status", "Attention Needed"),
        predicted_class=result["predicted_class"],
        predicted_class_te=result.get("predicted_class_te", ""),
        meaning=result.get("meaning", ""),
        meaning_te=result.get("meaning_te", ""),
        confidence=result["confidence"],
        severity=result["severity"],
        class_probabilities=result.get("class_probabilities") or {},
        tray_metrics=result.get("tray_metrics"),
        organic_treatment=result["organic_treatment"],
        organic_treatment_te=result.get("organic_treatment_te") or [],
        chemical_treatment=result["chemical_treatment"],
        chemical_treatment_te=result.get("chemical_treatment_te") or [],
        nearby_risk_crops=result.get("nearby_risk_crops") or [],
        dose_rate=result.get("dose_rate", ""),
        next_task=result.get("next_task", ""),
        next_task_te=result.get("next_task_te", ""),
        ai_provider=result.get("ai_provider", "local-fallback"),
        gradcam_overlay_b64=result.get("gradcam_overlay_b64", ""),
        original_thumb_b64=result.get("original_thumb_b64", ""),
        notes=payload.question[:200],
    )
    db.add(scan)
    db.commit()
    db.refresh(scan)
    out = LeafScanOut.model_validate(scan)
    out.ai_error = ai_err
    return out


@app.post("/api/ask/plant", response_model=LeafScanOut)
@app.post("/api/ask-ai", response_model=LeafScanOut)
async def ask_plant_ai(
    payload: AskPlantRequest,
    x_gemini_api_key: Optional[str] = Header(default=None, alias="X-Gemini-Api-Key"),
    db: Session = Depends(get_db),
):
    try:
        return await _execute_ask_plant(payload=payload, x_gemini_api_key=x_gemini_api_key, db=db)
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        return _json_error_response(exc, status_code=500)


@app.get("/api/scans", response_model=List[LeafScanOut])
def list_scans(db: Session = Depends(get_db)):
    return db.query(LeafScan).order_by(LeafScan.created_at.desc()).limit(30).all()


@app.post("/api/scans/{scan_id}/add-task", response_model=DailyTaskOut)
def add_treatment_task_from_scan(
    scan_id: int,
    mode: str = "organic",  # organic | chemical | next_task
    db: Session = Depends(get_db),
):
    scan = db.query(LeafScan).filter(LeafScan.id == scan_id).first()
    if not scan:
        raise HTTPException(status_code=404, detail="Leaf scan not found")

    crop_info = get_crop(scan.crop_slug or "green-chilli")
    crop_name = crop_info["name"] if crop_info else (scan.crop_slug or "Green Chilli")

    if mode == "next_task" and scan.next_task:
        title_en = f"[{crop_name}] {scan.next_task}"
        title_te = scan.next_task_te or title_en
        steps_en = scan.organic_treatment
        steps_te = scan.organic_treatment_te
    elif mode == "chemical":
        steps_en = scan.chemical_treatment
        steps_te = scan.chemical_treatment_te
        title_en = f"Chemical Rescue: {scan.predicted_class}"
        title_te = f"రసాయన నివారణ: {scan.predicted_class_te}"
    else:
        steps_en = scan.organic_treatment
        steps_te = scan.organic_treatment_te
        title_en = f"Organic Treatment: {scan.predicted_class}"
        title_te = f"సేంద్రియ చికిత్స: {scan.predicted_class_te}"

    batch = db.query(Batch).filter(Batch.id == scan.batch_id).first() if scan.batch_id else None
    parcel = db.query(FieldParcel).filter(FieldParcel.id == scan.parcel_id).first() if scan.parcel_id else None

    task = DailyTask(
        client_id=f"scan-task-{scan.id}-{mode}",
        title=title_en,
        title_te=title_te,
        description=" ".join(steps_en),
        description_te=" ".join(steps_te),
        task_date=date.today(),
        shift="evening",
        category="treatment",
        priority="high" if scan.severity in ("High", "Critical") else "normal",
        priority_tag="urgent_disease" if scan.severity in ("High", "Critical") else "routine",
        crop_slug=scan.crop_slug or "green-chilli",
        crop_name=crop_name,
        parcel_name=parcel.parcel_name if parcel else (batch.batch_code if batch else ""),
        scale_unit="trays" if batch else "guntas",
        scale_value=float(batch.tray_count) if batch else (float(parcel.area_guntas) if parcel else 10.0),
        source="diagnosis",
        batch_id=scan.batch_id,
        parcel_id=scan.parcel_id,
    )
    existing = db.query(DailyTask).filter(DailyTask.client_id == task.client_id).first()
    if existing:
        scan.task_added = True
        db.commit()
        return existing

    db.add(task)
    scan.task_added = True
    db.commit()
    db.refresh(task)
    return task


# ---------- 7-Day Outbreak Forecasting & Sticky Traps ----------
@app.get("/api/forecasts", response_model=List[DiseaseRiskForecastOut])
def get_forecasts(db: Session = Depends(get_db)):
    return db.query(DiseaseRiskForecast).order_by(DiseaseRiskForecast.forecast_date.asc()).all()


@app.post("/api/predict/outbreak-risk", response_model=List[DiseaseRiskForecastOut])
def predict_outbreak_risk(req: OutbreakPredictRequest, db: Session = Depends(get_db)):
    latest_trap = db.query(StickyTrapLog).order_by(StickyTrapLog.log_date.desc()).first()
    wf_per_trap = (latest_trap.whitefly_count / max(1, latest_trap.trap_count)) if latest_trap else 3.5
    th_per_trap = (latest_trap.thrips_count / max(1, latest_trap.trap_count)) if latest_trap else 4.5

    forecaster = get_forecaster()
    scored = forecaster.score_7_days(
        latitude=req.latitude,
        longitude=req.longitude,
        location_name=req.location_name,
        crop_age_days=req.crop_age_days,
        whitefly_per_trap=wf_per_trap,
        thrips_per_trap=th_per_trap,
    )

    db.query(DiseaseRiskForecast).delete()
    created_rows = []
    for row in scored:
        obj = DiseaseRiskForecast(**row)
        db.add(obj)
        created_rows.append(obj)
    db.commit()

    if req.auto_create_tasks:
        generate_daily_tasks_and_alerts(db, date.today())

    return db.query(DiseaseRiskForecast).order_by(DiseaseRiskForecast.forecast_date.asc()).all()


@app.get("/api/sticky-traps", response_model=List[StickyTrapOut])
def list_sticky_traps(db: Session = Depends(get_db)):
    return db.query(StickyTrapLog).order_by(StickyTrapLog.log_date.desc()).all()


@app.post("/api/sticky-traps", response_model=StickyTrapOut)
def create_sticky_trap(payload: StickyTrapCreate, db: Session = Depends(get_db)):
    if payload.client_id:
        existing = db.query(StickyTrapLog).filter(StickyTrapLog.client_id == payload.client_id).first()
        if existing:
            return existing
    log = StickyTrapLog(**payload.model_dump())
    db.add(log)
    db.commit()
    db.refresh(log)

    # Re-score outbreak forecast with new pest trap count
    batches = db.query(Batch).filter(Batch.status.in_(["nursery", "hardening"])).all()
    age = max([(date.today() - b.sowing_date).days for b in batches], default=21)
    predict_outbreak_risk(
        OutbreakPredictRequest(
            latitude=settings.default_lat,
            longitude=settings.default_lon,
            location_name=settings.default_location_name,
            crop_age_days=age,
            auto_create_tasks=True,
        ),
        db,
    )
    return log


# ---------- Multi-Crop Catalog, 6-Stage Crop Cycles & Stage 1 Soil Prep ----------
def _cycle_to_out(cy: CropCycle, db: Session) -> CropCycleOut:
    crop = get_crop(cy.crop_slug)
    today = date.today()
    das = (today - cy.sowing_date).days
    dat = (today - cy.transplant_date).days if cy.transplant_date else None
    stage = compute_cycle_stage(crop, cy.sowing_date, today) if crop else cy.current_stage
    parcel = db.query(FieldParcel).filter(FieldParcel.id == cy.parcel_id).first()
    return CropCycleOut(
        id=cy.id,
        cycle_code=cy.cycle_code,
        crop_slug=cy.crop_slug,
        crop_name=cy.crop_name,
        crop_name_te=cy.crop_name_te,
        variety_name=cy.variety_name,
        parcel_id=cy.parcel_id,
        parcel_name=parcel.parcel_name if parcel else f"Parcel #{cy.parcel_id}",
        batch_id=cy.batch_id,
        planting_method=cy.planting_method,
        area_guntas=cy.area_guntas,
        plant_population=cy.plant_population,
        sowing_date=cy.sowing_date,
        transplant_date=cy.transplant_date,
        expected_first_harvest=cy.expected_first_harvest,
        current_stage=stage,
        das=das,
        dat=dat,
        status=cy.status,
        notes=cy.notes,
    )


@app.get("/api/crops")
def get_crops_catalog():
    return load_crops()


@app.get("/api/season-templates")
def get_season_templates():
    return load_season_templates()


@app.get("/api/crop-cycles", response_model=List[CropCycleOut])
def list_crop_cycles(db: Session = Depends(get_db)):
    cycles = db.query(CropCycle).order_by(CropCycle.sowing_date.desc()).all()
    return [_cycle_to_out(c, db) for c in cycles]


@app.post("/api/crop-cycles", response_model=CropCycleOut)
def create_crop_cycle(payload: CropCycleCreate, db: Session = Depends(get_db)):
    crop = get_crop(payload.crop_slug)
    if not crop:
        raise HTTPException(status_code=400, detail=f"Unknown crop_slug: {payload.crop_slug}")

    parcel = None
    if payload.parcel_id:
        parcel = db.query(FieldParcel).filter(FieldParcel.id == payload.parcel_id).first()
    if not parcel:
        p_name = payload.new_parcel_name or f"{crop['name']} Plot ({payload.area_guntas} Guntas)"
        parcel = FieldParcel(
            parcel_name=p_name,
            parcel_name_te=p_name,
            area_guntas=payload.area_guntas,
            crop_slug=crop["slug"],
            variety_name=payload.variety_name or f"{crop['name']} Local/Hybrid",
            irrigation_source=payload.irrigation_source,
            soil_type=payload.soil_type,
            raised_bed_height_cm=payload.raised_bed_height_cm,
            drainage_status="good",
            plant_count=int(crop["plants_per_gunta"] * payload.area_guntas),
            field_input_cost_inr=round(payload.area_guntas * 950.0, 2),
        )
        db.add(parcel)
        db.flush()

    dates = compute_expected_dates(crop, payload.sowing_date)
    code = f"CYC-{crop['slug'][:4].upper()}-{datetime.utcnow().strftime('%m%d%H%M%S')}"
    cy = CropCycle(
        cycle_code=code,
        crop_slug=crop["slug"],
        crop_name=crop["name"],
        crop_name_te=crop["name_te"],
        variety_name=payload.variety_name or f"{crop['name']} Standard",
        parcel_id=parcel.id,
        planting_method=crop["planting_method"],
        area_guntas=payload.area_guntas,
        plant_population=int(crop["plants_per_gunta"] * payload.area_guntas),
        sowing_date=payload.sowing_date,
        transplant_date=dates["transplant_date"],
        expected_first_harvest=dates["expected_first_harvest"],
        current_stage=compute_cycle_stage(crop, payload.sowing_date),
        status="active",
        notes=payload.notes,
    )
    db.add(cy)
    db.flush()

    # Create initial Stage 1 Soil Prep & Root-Rot Prevention baseline log
    db.add(
        SoilPrepLog(
            parcel_id=parcel.id,
            crop_cycle_id=cy.id,
            log_date=date.today(),
            deep_ploughing_done=False,
            solarization_done=False,
            raised_bed_height_cm=payload.raised_bed_height_cm,
            drainage_ok=True,
            manure_type=payload.manure_type,
            manure_kg=round(crop["basal_manure_kg_per_gunta"] * payload.area_guntas),
            neem_cake_kg=round(crop["neem_cake_kg_per_gunta"] * payload.area_guntas, 1),
            trichoderma_g=round(crop["trichoderma_g_per_gunta"] * payload.area_guntas),
            soil_ph=6.5,
            soil_moisture_status="optimal",
            notes="Auto-created Stage 1 land prep & root-rot checklist.",
        )
    )
    db.commit()
    db.refresh(cy)

    # Generate entire 6-stage season schedule from Day -14 to Harvest
    generate_season_schedule_for_cycle(db, cy)
    generate_daily_tasks_and_alerts(db, date.today())
    return _cycle_to_out(cy, db)


@app.patch("/api/crop-cycles/{cycle_id}", response_model=CropCycleOut)
def update_crop_cycle(cycle_id: int, payload: CropCycleUpdate, db: Session = Depends(get_db)):
    cy = db.query(CropCycle).filter(CropCycle.id == cycle_id).first()
    if not cy:
        raise HTTPException(status_code=404, detail="Crop cycle not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(cy, k, v)
    db.commit()
    db.refresh(cy)
    return _cycle_to_out(cy, db)


@app.get("/api/soil-prep", response_model=List[SoilPrepLogOut])
def list_soil_prep_logs(parcel_id: Optional[int] = None, db: Session = Depends(get_db)):
    q = db.query(SoilPrepLog)
    if parcel_id is not None:
        q = q.filter(SoilPrepLog.parcel_id == parcel_id)
    return q.order_by(SoilPrepLog.log_date.desc(), SoilPrepLog.id.desc()).all()


@app.post("/api/soil-prep", response_model=SoilPrepLogOut)
def create_soil_prep_log(payload: SoilPrepLogCreate, db: Session = Depends(get_db)):
    log = SoilPrepLog(**payload.model_dump())
    db.add(log)
    parcel = db.query(FieldParcel).filter(FieldParcel.id == payload.parcel_id).first()
    if parcel:
        parcel.raised_bed_height_cm = payload.raised_bed_height_cm
        parcel.drainage_status = "good" if payload.drainage_ok else "waterlogging_risk"
    db.commit()
    db.refresh(log)
    return log


# ---------- Daily Field Tasks & Alerts ----------
@app.get("/api/tasks", response_model=List[DailyTaskOut])
def list_tasks(
    task_date: Optional[date] = None,
    crop_slug: Optional[str] = None,
    parcel_id: Optional[int] = None,
    priority_tag: Optional[str] = None,
    completed: Optional[bool] = None,
    db: Session = Depends(get_db),
):
    q = db.query(DailyTask)
    if task_date:
        q = q.filter(DailyTask.task_date == task_date)
    if crop_slug and crop_slug != "all":
        q = q.filter(DailyTask.crop_slug.in_([crop_slug, "all"]))
    if parcel_id is not None:
        q = q.filter(DailyTask.parcel_id == parcel_id)
    if priority_tag and priority_tag != "all":
        q = q.filter(DailyTask.priority_tag == priority_tag)
    if completed is not None:
        q = q.filter(DailyTask.completed == completed)
    return q.order_by(DailyTask.task_date.desc(), DailyTask.shift.asc(), DailyTask.completed.asc()).all()


@app.post("/api/tasks", response_model=DailyTaskOut)
def create_task(payload: DailyTaskCreate, db: Session = Depends(get_db)):
    if payload.client_id:
        existing = db.query(DailyTask).filter(DailyTask.client_id == payload.client_id).first()
        if existing:
            return existing
    task = DailyTask(**payload.model_dump())
    if task.completed:
        task.completed_at = datetime.utcnow()
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@app.patch("/api/tasks/{task_id}", response_model=DailyTaskOut)
def update_task(task_id: int, payload: DailyTaskUpdate, db: Session = Depends(get_db)):
    task = db.query(DailyTask).filter(DailyTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if payload.completed is not None:
        task.completed = payload.completed
        task.completed_at = datetime.utcnow() if payload.completed else None
    if payload.voice_note is not None:
        task.voice_note = payload.voice_note
    if payload.shift is not None:
        task.shift = payload.shift
    if payload.priority is not None:
        task.priority = payload.priority
    db.commit()
    db.refresh(task)
    return task


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.query(DailyTask).filter(DailyTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.commit()
    return {"deleted": task_id}


@app.post("/api/tasks/generate")
def trigger_task_generation(db: Session = Depends(get_db)):
    return generate_daily_tasks_and_alerts(db, date.today())


@app.get("/api/alerts", response_model=List[AlertOut])
def list_alerts(include_acked: bool = False, db: Session = Depends(get_db)):
    q = db.query(Alert)
    if not include_acked:
        q = q.filter(Alert.acknowledged == False)
    return q.order_by(Alert.target_date.asc()).all()


@app.post("/api/alerts/{alert_id}/ack", response_model=AlertOut)
def acknowledge_alert(alert_id: int, db: Session = Depends(get_db)):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    alert.acknowledged = True
    db.commit()
    db.refresh(alert)
    return alert


# ---------- DIY Fertilizer Recipes ----------
@app.get("/api/recipes", response_model=List[FertilizerRecipeOut])
def list_recipes(db: Session = Depends(get_db)):
    return db.query(FertilizerRecipe).order_by(FertilizerRecipe.id.asc()).all()


# ---------- Nursery Trial Batches, Field Parcels (Guntas), Harvests & Analytics ----------
@app.get("/api/batches", response_model=List[BatchOut])
def list_batches(db: Session = Depends(get_db)):
    return [_batch_to_out(b) for b in db.query(Batch).order_by(Batch.sowing_date.desc()).all()]


@app.post("/api/batches", response_model=BatchOut)
def create_batch(payload: BatchCreate, db: Session = Depends(get_db)):
    data = payload.model_dump()
    if not data.get("total_cavities"):
        data["total_cavities"] = data["tray_count"] * data["cavities_per_tray"]
    batch = Batch(**data)
    db.add(batch)
    db.commit()
    db.refresh(batch)
    return _batch_to_out(batch)


@app.patch("/api/batches/{batch_id}", response_model=BatchOut)
def update_batch(batch_id: int, payload: BatchUpdate, db: Session = Depends(get_db)):
    batch = db.query(Batch).filter(Batch.id == batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Batch not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(batch, k, v)
    db.commit()
    db.refresh(batch)
    return _batch_to_out(batch)


@app.get("/api/parcels", response_model=List[FieldParcelOut])
def list_parcels(db: Session = Depends(get_db)):
    return [_parcel_to_out(p, db) for p in db.query(FieldParcel).order_by(FieldParcel.id.asc()).all()]


@app.post("/api/parcels", response_model=FieldParcelOut)
def create_parcel(payload: FieldParcelCreate, db: Session = Depends(get_db)):
    parcel = FieldParcel(**payload.model_dump())
    db.add(parcel)
    db.commit()
    db.refresh(parcel)
    return _parcel_to_out(parcel, db)


@app.get("/api/harvests", response_model=List[HarvestLogOut])
def list_harvests(db: Session = Depends(get_db)):
    return db.query(HarvestLog).order_by(HarvestLog.harvest_date.desc()).all()


@app.post("/api/harvests", response_model=HarvestLogOut)
def create_harvest(payload: HarvestLogCreate, db: Session = Depends(get_db)):
    if payload.client_id:
        existing = db.query(HarvestLog).filter(HarvestLog.client_id == payload.client_id).first()
        if existing:
            return existing
    data = payload.model_dump()
    data["revenue_inr"] = round(data["weight_kg"] * data["market_price_per_kg"], 2)
    log = HarvestLog(**data)
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


@app.get("/api/analytics/summary")
def analytics_summary(db: Session = Depends(get_db)):
    batches = [_batch_to_out(b) for b in db.query(Batch).all()]
    parcels = [_parcel_to_out(p, db) for p in db.query(FieldParcel).all()]
    harvests = db.query(HarvestLog).order_by(HarvestLog.harvest_date.asc()).all()

    variety_stats = {}
    for b in batches:
        v = b.variety_name
        entry = variety_stats.setdefault(
            v,
            {
                "variety_name": v,
                "variety_name_te": b.variety_name_te,
                "trays": 0,
                "total_cavities": 0,
                "healthy_transplants": 0,
                "nursery_cost_inr": 0.0,
                "field_guntas": 0.0,
                "harvest_kg": 0.0,
                "revenue_inr": 0.0,
                "net_profit_inr": 0.0,
            },
        )
        entry["trays"] += b.tray_count
        entry["total_cavities"] += b.total_cavities
        entry["healthy_transplants"] += b.surviving_healthy_count
        entry["nursery_cost_inr"] += b.total_cost_inr

    for p in parcels:
        v = p.variety_name
        entry = variety_stats.setdefault(
            v,
            {
                "variety_name": v,
                "variety_name_te": "",
                "trays": 0,
                "total_cavities": 0,
                "healthy_transplants": 0,
                "nursery_cost_inr": 0.0,
                "field_guntas": 0.0,
                "harvest_kg": 0.0,
                "revenue_inr": 0.0,
                "net_profit_inr": 0.0,
            },
        )
        entry["field_guntas"] += p.area_guntas
        entry["harvest_kg"] += p.total_harvest_kg
        entry["revenue_inr"] += p.total_revenue_inr
        entry["net_profit_inr"] += p.net_profit_inr

    for v, e in variety_stats.items():
        e["survival_pct"] = round((e["healthy_transplants"] / max(1, e["total_cavities"])) * 100.0, 1)
        e["cost_per_transplant"] = round(e["nursery_cost_inr"] / max(1, e["healthy_transplants"]), 2)
        e["yield_per_gunta_kg"] = round(e["harvest_kg"] / max(0.1, e["field_guntas"]), 1) if e["field_guntas"] > 0 else 0.0

    return {
        "batches": batches,
        "parcels": parcels,
        "variety_comparison": list(variety_stats.values()),
        "harvest_series": [
            {
                "date": h.harvest_date.isoformat(),
                "parcel_id": h.parcel_id,
                "weight_kg": h.weight_kg,
                "revenue_inr": h.revenue_inr,
                "price_per_kg": h.market_price_per_kg,
            }
            for h in harvests
        ],
    }


@app.get("/api/export/csv")
def export_csv(db: Session = Depends(get_db)):
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Section", "Code/Name", "Variety", "Scale", "Survival % / Yield per Gunta", "Cost (INR)", "Revenue (INR)", "Net Profit (INR)"])

    for b in db.query(Batch).all():
        bo = _batch_to_out(b)
        writer.writerow([
            "Nursery Batch",
            bo.batch_code,
            bo.variety_name,
            f"{bo.tray_count} trays ({bo.total_cavities} cavities)",
            f"{bo.survival_pct}% survival (INR {bo.cost_per_healthy_transplant}/plant)",
            bo.total_cost_inr,
            0,
            -bo.total_cost_inr,
        ])

    for p in db.query(FieldParcel).all():
        po = _parcel_to_out(p, db)
        writer.writerow([
            "Field Parcel",
            po.parcel_name,
            po.variety_name,
            f"{po.area_guntas} Guntas",
            f"{po.yield_kg_per_gunta} kg/Gunta ({po.total_harvest_kg} kg total)",
            po.field_input_cost_inr,
            po.total_revenue_inr,
            po.net_profit_inr,
        ])

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=chilli_nursery_trial_report.csv"},
    )


# ---------- Offline PWA Batch Sync ----------
@app.post("/api/sync")
def sync_offline_queue(payload: SyncPayload, db: Session = Depends(get_db)):
    synced = {"tasks_updated": 0, "tasks_created": 0, "traps_created": 0, "harvests_created": 0}

    for item in payload.task_updates:
        tid = item.get("id")
        cid = item.get("client_id")
        task = None
        if tid:
            task = db.query(DailyTask).filter(DailyTask.id == tid).first()
        elif cid:
            task = db.query(DailyTask).filter(DailyTask.client_id == cid).first()
        if task:
            if "completed" in item:
                task.completed = bool(item["completed"])
                task.completed_at = datetime.utcnow() if task.completed else None
            if "voice_note" in item:
                task.voice_note = str(item["voice_note"])
            synced["tasks_updated"] += 1

    for nt in payload.new_tasks:
        if nt.client_id and db.query(DailyTask).filter(DailyTask.client_id == nt.client_id).first():
            continue
        t = DailyTask(**nt.model_dump())
        if t.completed:
            t.completed_at = datetime.utcnow()
        db.add(t)
        synced["tasks_created"] += 1

    for tr in payload.new_traps:
        if tr.client_id and db.query(StickyTrapLog).filter(StickyTrapLog.client_id == tr.client_id).first():
            continue
        db.add(StickyTrapLog(**tr.model_dump()))
        synced["traps_created"] += 1

    for hv in payload.new_harvests:
        if hv.client_id and db.query(HarvestLog).filter(HarvestLog.client_id == hv.client_id).first():
            continue
        d = hv.model_dump()
        d["revenue_inr"] = round(d["weight_kg"] * d["market_price_per_kg"], 2)
        db.add(HarvestLog(**d))
        synced["harvests_created"] += 1

    db.commit()
    return {"status": "synced", **synced}
