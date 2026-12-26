import io
import os
import tempfile
from PIL import Image
import pytest
from fastapi.testclient import TestClient

# Use isolated temp SQLite DB for tests
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"

from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _make_leaf_png(rgb=(40, 130, 50)) -> bytes:
    img = Image.new("RGB", (224, 224), rgb)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_health_and_seeded_trials(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    batches = client.get("/api/batches").json()
    assert len(batches) >= 2
    varieties = {b["variety_name"] for b in batches}
    assert "Sarpan Chilli-132" in varieties
    assert "VNR-145" in varieties
    assert any(b["tray_count"] == 21 and b["cavities_per_tray"] == 104 for b in batches)


def test_recipes_and_tasks_with_telugu(client):
    recipes = client.get("/api/recipes").json()
    assert len(recipes) == 4
    slugs = {x["slug"] for x in recipes}
    assert "banana-peel-potassium" in slugs
    assert "cow-dung-vermicompost-tea" in slugs
    assert "chulha-wood-ash-eggshell" in slugs
    assert "onion-garlic-antifungal-rinse" in slugs
    assert all(x["name_te"] for x in recipes)

    tasks = client.get("/api/tasks").json()
    assert len(tasks) > 0
    assert any(tk["lead_time_hours"] >= 48 for tk in tasks)


def test_leaf_prediction_gradcam_and_add_task(client, monkeypatch):
    import httpx

    async def _fail_gemini(self, *args, **kwargs):
        raise RuntimeError("Offline test fallback to local MobileNetV3")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fail_gemini)
    img_bytes = _make_leaf_png((180, 175, 45))
    r = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFallbackKey"},
        files={"file": ("sample_clcv_curl.png", img_bytes, "image/png")},
        data={"notes": "Top shoot curling"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["predicted_class"]
    assert data["predicted_class_te"]
    assert data["confidence"] > 0
    assert data["gradcam_overlay_b64"].startswith("data:image/png;base64,")
    assert len(data["organic_treatment"]) >= 1
    assert len(data["chemical_treatment"]) >= 1

    # One-tap add treatment to today's tasks
    r2 = client.post(f"/api/scans/{data['id']}/add-task?mode=organic")
    assert r2.status_code == 200
    assert r2.json()["source"] == "diagnosis"


def test_tray_overview_segmentation_and_report_card(client, monkeypatch):
    import httpx

    async def _fail_gemini(self, *args, **kwargs):
        raise RuntimeError("Offline test fallback to local tray analyzer")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fail_gemini)
    # Create synthetic wide nursery tray image: dark cocopeat, green seedlings, and yellow sticky trap
    img = Image.new("RGB", (390, 240), (35, 25, 20))
    from PIL import ImageDraw
    draw = ImageDraw.Draw(img)
    for row in range(8):
        for col in range(13):
            if (row + col) % 4 != 0:  # ~75% filled green cells, ~25% empty cocopeat gaps
                x0, y0 = col * 30 + 5, row * 30 + 5
                draw.ellipse([x0, y0, x0 + 20, y0 + 20], fill=(38, 155, 52))
    # Add yellow sticky trap
    draw.rectangle([330, 10, 380, 75], fill=(250, 225, 20))
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    r = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFallbackKey"},
        files={"file": ("nursery_tray_overview.png", buf.getvalue(), "image/png")},
        data={"scan_mode": "tray", "notes": "21 trays bench check"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["scan_mode"] == "tray"
    assert data["meaning"]
    assert data["tray_metrics"] is not None
    assert data["tray_metrics"]["yellow_trap_detected"] is True
    assert data["tray_metrics"]["empty_cell_gaps_count"] > 0
    assert len(data["organic_treatment"]) >= 1
    assert len(data["chemical_treatment"]) >= 1


def test_outbreak_forecast_and_sticky_trap(client):
    r = client.post(
        "/api/predict/outbreak-risk",
        json={
            "latitude": 16.3067,
            "longitude": 80.4365,
            "location_name": "Guntur Chilli Belt, AP",
            "crop_age_days": 20,
            "auto_create_tasks": True,
        },
    )
    assert r.status_code == 200
    days = r.json()
    assert len(days) == 7
    assert all(d["damping_off_level"] in ("Low", "Moderate", "High") for d in days)

    trap_r = client.post(
        "/api/sticky-traps",
        json={
            "log_date": days[0]["forecast_date"],
            "trap_count": 4,
            "whitefly_count": 32,
            "thrips_count": 40,
            "mite_damage_score": 4,
            "notes": "High trap count test",
        },
    )
    assert trap_r.status_code == 200


def test_offline_sync_and_csv_export(client):
    sync_r = client.post(
        "/api/sync",
        json={
            "task_updates": [],
            "new_tasks": [
                {
                    "client_id": "offline-test-1",
                    "title": "Offline test mist check",
                    "task_date": "2026-12-14",
                    "shift": "morning",
                    "category": "irrigation",
                    "priority": "normal",
                    "voice_note": "Recorded offline",
                }
            ],
            "new_traps": [],
            "new_harvests": [],
        },
    )
    assert sync_r.status_code == 200
    assert sync_r.json()["tasks_created"] == 1

    csv_r = client.get("/api/export/csv")
    assert csv_r.status_code == 200
    assert "Sarpan Chilli-132" in csv_r.text
    assert "Guntas" in csv_r.text


def test_multicrop_catalog_wizard_and_soil_prep(client):
    crops = client.get("/api/crops").json()
    assert len(crops) == 13
    slugs = {c["slug"] for c in crops}
    for expected in [
        "green-chilli", "tomato", "brinjal", "marigold",
        "cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd",
        "chikkudu", "amaranthus", "spinach", "paddy", "corn",
    ]:
        assert expected in slugs

    templates = client.get("/api/season-templates").json()
    assert len(templates["stages"]) == 6

    from datetime import date, timedelta

    # Launch new Bitter Gourd cycle via Add New Crop Cycle wizard endpoint (future sowing date -> Stage 1 Land Prep)
    future_sow_date = (date.today() + timedelta(days=5)).isoformat()
    r = client.post(
        "/api/crop-cycles",
        json={
            "crop_slug": "bitter-gourd",
            "variety_name": "Palee F1",
            "new_parcel_name": "East Pandal 4G",
            "area_guntas": 4.0,
            "sowing_date": future_sow_date,
            "manure_type": "Buffalo/Cow Dung",
        },
    )
    assert r.status_code == 200
    cy = r.json()
    assert cy["crop_slug"] == "bitter-gourd"
    assert cy["plant_population"] == 340
    assert cy["current_stage"] == 1  # Before sowing date -> Stage 1 Land Prep

    # Verify Stage 1 Day -14 task was generated automatically
    bg_tasks = client.get("/api/tasks?crop_slug=bitter-gourd").json()
    assert any(t["stage_number"] == 1 for t in bg_tasks)
    assert any("Trellis" in t["title"] for t in bg_tasks)

    # Log Stage 1 soil prep & root-rot readiness
    prep_r = client.post(
        "/api/soil-prep",
        json={
            "parcel_id": cy["parcel_id"],
            "crop_cycle_id": cy["id"],
            "log_date": "2026-12-18",
            "deep_ploughing_done": True,
            "solarization_done": True,
            "raised_bed_height_cm": 20.0,
            "drainage_ok": True,
            "manure_type": "Buffalo/Cow Dung",
            "manure_kg": 1200.0,
            "neem_cake_kg": 22.0,
            "trichoderma_g": 200.0,
            "soil_ph": 6.5,
            "soil_moisture_status": "optimal",
        },
    )
    assert prep_r.status_code == 200


def test_peddapalli_defaults_and_weather_adjusted_watering(client):
    from datetime import date, timedelta
    from app.config import settings
    from app.database import SessionLocal
    from app.models import DiseaseRiskForecast, DailyTask
    from app.services.task_engine import generate_daily_tasks_and_alerts

    assert settings.default_lat == pytest.approx(18.615, abs=1e-3)
    assert settings.default_lon == pytest.approx(79.375, abs=1e-3)
    assert "Peddapalli" in settings.default_location_name

    # Seeded / trap-updated forecasts should reflect Peddapalli / Dhulikatta, Telangana
    fc_list = client.get("/api/forecasts").json()
    assert len(fc_list) >= 1
    assert "Peddapalli" in fc_list[0]["location_name"]

    db = SessionLocal()
    try:
        hot_day = date.today() + timedelta(days=2)
        rain_day = date.today() + timedelta(days=3)

        db.query(DiseaseRiskForecast).filter(
            DiseaseRiskForecast.forecast_date.in_([hot_day, rain_day])
        ).delete(synchronize_session=False)
        db.query(DailyTask).filter(
            DailyTask.task_date.in_([hot_day, rain_day])
        ).delete(synchronize_session=False)

        db.add_all([
            DiseaseRiskForecast(
                forecast_date=hot_day,
                location_name="Peddapalli / Dhulikatta, Telangana",
                temp_max_c=38.0,
                temp_min_c=24.0,
                humidity_pct=45.0,
                rain_mm=0.0,
                leaf_wetness_hours=1.0,
                crop_age_days=30,
                whitefly_per_trap=3.0,
                thrips_per_trap=4.0,
                damping_off_score=0.1,
                damping_off_level="Low",
                clcv_vector_score=0.3,
                clcv_vector_level="Low",
                fungal_spot_score=0.1,
                fungal_spot_level="Low",
                advisory="Hot afternoon.",
                advisory_te="ఎండ ఎక్కువ.",
                weather_source="test",
            ),
            DiseaseRiskForecast(
                forecast_date=rain_day,
                location_name="Peddapalli / Dhulikatta, Telangana",
                temp_max_c=28.0,
                temp_min_c=22.0,
                humidity_pct=88.0,
                rain_mm=12.5,
                leaf_wetness_hours=14.0,
                crop_age_days=31,
                whitefly_per_trap=2.0,
                thrips_per_trap=2.0,
                damping_off_score=0.7,
                damping_off_level="High",
                clcv_vector_score=0.2,
                clcv_vector_level="Low",
                fungal_spot_score=0.7,
                fungal_spot_level="High",
                advisory="Rain expected.",
                advisory_te="వర్షం.",
                weather_source="test",
            ),
        ])
        db.commit()

        generate_daily_tasks_and_alerts(db, target_date=hot_day)
        generate_daily_tasks_and_alerts(db, target_date=rain_day)

        hot_tasks = db.query(DailyTask).filter(DailyTask.task_date == hot_day).all()
        rain_tasks = db.query(DailyTask).filter(DailyTask.task_date == rain_day).all()

        assert any("Shorten Drip Interval" in t.title for t in hot_tasks)
        assert any("Pause Borewell Drip" in t.title for t in rain_tasks)
    finally:
        db.close()


def test_paddy_and_corn_cycles_ai_scan_and_weather_alerts(client, monkeypatch):
    import httpx
    from datetime import date, timedelta
    from app.database import SessionLocal
    from app.models import Alert, DailyTask, DiseaseRiskForecast
    from app.services.task_engine import generate_daily_tasks_and_alerts

    async def _fail_gemini(self, *args, **kwargs):
        raise RuntimeError("Offline test fallback to crop-aware MobileNetV3")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fail_gemini)

    # 1. AI Leaf Scanner returns Paddy & Maize disease cards
    for crop_slug, fname, expected_cls in [
        ("paddy", "sample_paddy_blast.png", "Paddy Blast (Magnaporthe)"),
        ("corn", "sample_maize_faw.png", "Maize Fall Armyworm (FAW)"),
        ("corn", "sample_maize_stalk_rot.png", "Maize Charcoal / Stalk Rot & Root Rot"),
    ]:
        r = client.post(
            "/api/predict/leaf",
            headers={"X-Gemini-Api-Key": "AIzaSyTestFallbackKey"},
            files={"file": (fname, _make_leaf_png((95, 110, 45)), "image/png")},
            data={"scan_mode": "leaf", "crop_slug": crop_slug},
        )
        assert r.status_code == 200
        body = r.json()
        assert body["predicted_class"] == expected_cls
        assert len(body["organic_treatment"]) >= 1
        assert len(body["chemical_treatment"]) >= 1

    # 2. Launch Paddy & Corn cycles and check Open-Meteo alerts (Paddy >85% RH Blast / rain drainage, Corn >35C silking + FAW whorl)
    base_day = date.today() + timedelta(days=12)
    sow_date = (base_day - timedelta(days=26)).isoformat()

    paddy_r = client.post(
        "/api/crop-cycles",
        json={
            "crop_slug": "paddy",
            "variety_name": "BPT-5204 Samba Masuri",
            "new_parcel_name": "North Tank Paddy 5G",
            "area_guntas": 5.0,
            "sowing_date": sow_date,
        },
    )
    assert paddy_r.status_code == 200

    corn_r = client.post(
        "/api/crop-cycles",
        json={
            "crop_slug": "corn",
            "variety_name": "Dekalb DKC 9217",
            "new_parcel_name": "Ridge Maize 6G",
            "area_guntas": 6.0,
            "sowing_date": sow_date,
        },
    )
    assert corn_r.status_code == 200

    db = SessionLocal()
    try:
        db.query(DiseaseRiskForecast).filter(
            DiseaseRiskForecast.forecast_date.in_([base_day, base_day + timedelta(days=1)])
        ).delete(synchronize_session=False)
        db.add_all([
            DiseaseRiskForecast(
                forecast_date=base_day,
                location_name="Peddapalli / Dhulikatta, Telangana",
                temp_max_c=37.2,
                temp_min_c=24.0,
                humidity_pct=52.0,
                rain_mm=0.0,
                leaf_wetness_hours=1.0,
                crop_age_days=26,
                whitefly_per_trap=2.0,
                thrips_per_trap=2.0,
                damping_off_score=0.1,
                damping_off_level="Low",
                clcv_vector_score=0.2,
                clcv_vector_level="Low",
                fungal_spot_score=0.1,
                fungal_spot_level="Low",
                advisory="Hot dry afternoon.",
                advisory_te="ఎండ.",
                weather_source="test",
            ),
            DiseaseRiskForecast(
                forecast_date=base_day + timedelta(days=1),
                location_name="Peddapalli / Dhulikatta, Telangana",
                temp_max_c=29.0,
                temp_min_c=23.0,
                humidity_pct=91.0,
                rain_mm=15.0,
                leaf_wetness_hours=14.0,
                crop_age_days=27,
                whitefly_per_trap=1.0,
                thrips_per_trap=1.0,
                damping_off_score=0.7,
                damping_off_level="High",
                clcv_vector_score=0.1,
                clcv_vector_level="Low",
                fungal_spot_score=0.8,
                fungal_spot_level="High",
                advisory="Heavy rain & blast humidity.",
                advisory_te="వర్షం.",
                weather_source="test",
            ),
        ])
        db.commit()

        generate_daily_tasks_and_alerts(db, target_date=base_day)

        alerts = db.query(Alert).all()
        tasks = db.query(DailyTask).filter(DailyTask.task_date == base_day).all()
        alert_titles = [a.title for a in alerts]
        task_titles = [t.title for t in tasks]

        assert any("Paddy Drainage Alert" in t for t in alert_titles)
        assert any("Paddy Blast Risk (>85% Humidity)" in t for t in alert_titles)
        assert any("Corn High Heat (>35°C) Silking Alert" in t for t in alert_titles)
        assert any("Corn Fall Armyworm Whorl Check" in t for t in alert_titles)
        assert any("FAW Whorl Check" in t for t in task_titles)

        faw_task = next(t for t in tasks if "FAW Whorl Check" in t.title)
        assert faw_task.crop_name == "Corn (Maize)"
        assert faw_task.step_key == "whorl-neem-spray"
        assert faw_task.scale_unit == "guntas"
        assert faw_task.scale_value == pytest.approx(6.0, abs=1e-2)
        assert "Ridge Maize 6G" in faw_task.parcel_name
        assert faw_task.das.startswith("Day ")

        nursery_task = next((t for t in tasks if t.scale_unit == "trays"), None)
        assert nursery_task is not None
        assert nursery_task.crop_name == "Green Chilli"
        assert nursery_task.scale_value >= 15.0
    finally:
        db.close()


def test_gemini_vision_integration_and_fallback(client, monkeypatch):
    import json
    import httpx
    from app.config import settings

    # 1. Health reports gemini_configured flag cleanly
    h = client.get("/api/health")
    assert h.status_code == 200
    assert "gemini_configured" in h.json()

    # 2. Without header key or .env key, /api/predict/leaf returns 401 BYOK prompt
    orig_key = settings.gemini_api_key
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "gemini_api_key", "")
    fb_r = client.post(
        "/api/predict/leaf",
        files={"file": ("chilli_leaf.png", _make_leaf_png((45, 130, 50)), "image/png")},
        data={"scan_mode": "leaf", "crop_slug": "green-chilli", "das_stage": "Day 22", "lang": "en"},
    )
    assert fb_r.status_code == 401
    assert fb_r.json()["error"] == "Please enter your free Gemini API key in Settings to use live AI scanning."

    # 2b. When key IS provided and Gemini fails, /api/predict/leaf falls back cleanly to local classifier
    async def _fail_live_post(self, *args, **kwargs):
        raise RuntimeError("Simulated Gemini network error")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fail_live_post)
    fb_r2 = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyHeaderPriorityTest"},
        files={"file": ("chilli_leaf.png", _make_leaf_png((45, 130, 50)), "image/png")},
        data={"scan_mode": "leaf", "crop_slug": "green-chilli", "das_stage": "Day 22", "lang": "en"},
    )
    assert fb_r2.status_code == 200
    fb_data = fb_r2.json()
    assert fb_data["ai_provider"] == "local-fallback"
    assert fb_data["scan_type"] == "single_leaf"
    assert fb_data["next_task"]

    # 3. With GEMINI_API_KEY + mocked concise minified JSON Gemini Vision responses
    class _FakeResponse:
        def __init__(self, payload):
            self.status_code = 200
            self._payload = payload
            self.text = json.dumps(payload)

        def json(self):
            return self._payload

    captured_requests = []

    async def _fake_post(self, url, params=None, json=None, **kwargs):
        captured_requests.append({"url": url, "params": params, "json": json})
        body = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": (
                                    '{"p":"మొక్కజొన్న (Corn)","v":"field","d":"మొక్కజొన్న కత్తెర పురుగు (FAW)","c":"సుడిలో లార్వా ఆకులు తినడం వల్ల రంధ్రాలు",'
                                    '"org":"నింబిసిడిన్ 300 PPM","prep":["5 మి.లీ/లీటర్ నీటిలో కలపండి","సాయంత్రం సుడిలో పిచికారీ చేయండి","పొడి ఇసుక+బూడిద వేయండి"],'
                                    '"chem":"Emamectin Benzoate (Proclaim)","dose":"0.4 g/L whorl spray",'
                                    '"risk":["వరి","జొన్న"]}'
                                )
                            }
                        ]
                    }
                }
            ]
        }
        return _FakeResponse(body)

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)

    gem_r = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFakeKey123"},
        files={"file": ("unknown_photo.png", _make_leaf_png((65, 115, 35)), "image/png")},
        data={"scan_mode": "auto", "crop_slug": "auto", "das_stage": "Day 26", "lang": "te"},
    )
    assert gem_r.status_code == 200
    gd = gem_r.json()
    assert gd["ai_provider"] == "gemini-vision"
    assert gd["detected_plant"] == "మొక్కజొన్న (Corn)"
    assert gd["scan_type"] == "single_leaf"
    assert gd["tray_metrics"] is None  # Strictly skipped when v == "field"
    assert gd["health_status"] == "Critical"
    assert gd["predicted_class"] == "మొక్కజొన్న కత్తెర పురుగు (FAW)"
    assert gd["dose_rate"] == "0.4 g/L whorl spray"
    assert gd["nearby_risk_crops"] == ["వరి", "జొన్న"]
    assert len(gd["organic_treatment"]) == 3
    assert len(captured_requests) == 1
    assert "models/gemini-3.5-flash-lite:generateContent" in captured_requests[0]["url"]
    sent_payload = captured_requests[0]["json"]
    # Strict camelCase REST payload keys & no pre-selected crop override
    assert list(sent_payload.keys()) == ["systemInstruction", "contents", "generationConfig"]
    sent_parts = sent_payload["contents"][0]["parts"]
    assert sent_parts[0]["text"] == "das=26;lang=te"
    assert "inlineData" in sent_parts[1]
    assert sent_parts[1]["inlineData"]["mimeType"] == "image/jpeg"
    assert not sent_parts[1]["inlineData"]["data"].startswith("data:")
    gen_cfg = sent_payload["generationConfig"]
    assert gen_cfg["responseMimeType"] == "application/json"
    assert gen_cfg["maxOutputTokens"] == 768
    assert "thinkingConfig" not in gen_cfg
    assert "responseSchema" not in gen_cfg

    # Verify 404 on primary model falls back cleanly to gemini-3.6-flash (never deprecated 2.0-flash)
    fallback_urls = []

    async def _fake_404_then_ok(self, url, params=None, json=None, **kwargs):
        fallback_urls.append(url)
        if "gemini-3.5-flash-lite" in url:
            r404 = _FakeResponse({"error": {"code": 404, "message": "not found"}})
            r404.status_code = 404
            return r404
        return _FakeResponse({
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": '{"p":"Green Chilli","v":"field","d":"Healthy","c":"none","org":"none","prep":[],"chem":"none","dose":"none","risk":[]}'
                    }]
                }
            }]
        })

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_404_then_ok)
    fb_ask = client.post(
        "/api/ask-ai",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFakeKey123"},
        json={"question": "Fallback check", "crop_slug": "green-chilli", "lang": "en"},
    )
    assert fb_ask.status_code == 200
    assert fb_ask.json()["ai_provider"] == "gemini-vision"
    assert any("gemini-3.5-flash-lite" in u for u in fallback_urls)
    assert any("gemini-3.6-flash" in u for u in fallback_urls)

    # Add Gemini's nextTask directly to Today's Tasks
    nt_r = client.post(f"/api/scans/{gd['id']}/add-task?mode=next_task")
    assert nt_r.status_code == 200

    # 4. Healthy minified response rule
    async def _fake_healthy_post(self, url, params=None, json=None, **kwargs):
        return _FakeResponse({
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": '{"p":"Paddy (Rice)","v":"field","d":"Healthy","c":"none","org":"none","prep":[],"chem":"none","dose":"none","risk":[]}'
                    }]
                }
            }]
        })

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_healthy_post)
    hl_r = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFakeKey123"},
        files={"file": ("healthy_paddy.png", _make_leaf_png((30, 140, 40)), "image/png")},
        data={"scan_mode": "auto", "crop_slug": "auto", "das_stage": "Day 35", "lang": "en"},
    )
    assert hl_r.status_code == 200
    hd = hl_r.json()
    assert hd["detected_plant"] == "Paddy (Rice)"
    assert hd["health_status"] == "Healthy"
    assert hd["severity"] == "None"
    assert hd["tray_metrics"] is None
    assert hd["nearby_risk_crops"] == []
    assert hd["dose_rate"] == ""

    # 5. Whole tray overview via Gemini Vision (v == "tray") populates tray_metrics + segmentation overlay
    async def _fake_tray_post(self, url, params=None, json=None, **kwargs):
        return _FakeResponse({
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": (
                            '{"p":"Green Chilli Seedlings","v":"tray","d":"22 empty germination gaps, wet algae risk","c":"Uneven misting in outer pro-trays",'
                            '"org":"Trichoderma + Wood Ash","prep":["Cut evening misting","Drench Trichoderma 5g/L","Gap-fill bare cells"],'
                            '"chem":"Metalaxyl+Mancozeb (Ridomil Gold)","dose":"2 g/L spot drench",'
                            '"risk":["Tomato","Brinjal"]}'
                        )
                    }]
                }
            }]
        })

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_tray_post)
    tray_r = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFakeKey123"},
        files={"file": ("protray_wide.png", _make_leaf_png((30, 120, 40)), "image/png")},
        data={"scan_mode": "auto", "crop_slug": "auto", "das_stage": "Day 14", "lang": "en"},
    )
    assert tray_r.status_code == 200
    td = tray_r.json()
    assert td["ai_provider"] == "gemini-vision"
    assert td["detected_plant"] == "Green Chilli Seedlings"
    assert td["scan_type"] == "whole_tray_or_bed"
    assert td["nearby_risk_crops"] == ["Tomato", "Brinjal"]
    assert td["dose_rate"] == "2 g/L spot drench"
    assert td["tray_metrics"] is not None
    assert td["gradcam_overlay_b64"].startswith("data:image/png;base64,")

    # 6. Ask Plant text prompt endpoint (/api/ask/plant) with mocked Gemini + without key fallback
    captured_requests.clear()
    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)
    ask_r = client.post(
        "/api/ask/plant",
        headers={"X-Gemini-Api-Key": "AIzaSyTestFakeKey123"},
        json={
            "question": "My Dekalb DKC 9217 maize has holes in the central whorl",
            "crop_slug": "auto",
            "das_stage": "Day 26",
            "lang": "te",
        },
    )
    assert ask_r.status_code == 200
    ad = ask_r.json()
    assert ad["ai_provider"] == "gemini-vision"
    assert ad["detected_plant"] == "మొక్కజొన్న (Corn)"
    assert ad["ai_error"] is None
    # Text-only request MUST completely omit inlineData
    assert len(captured_requests) == 1
    ask_parts = captured_requests[0]["json"]["contents"][0]["parts"]
    assert len(ask_parts) == 1 and "inlineData" not in ask_parts[0]

    # Missing key on /api/ask/plant and /api/ask-ai returns 401 BYOK error
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "gemini_api_key", "")
    ask_fb = client.post(
        "/api/ask-ai",
        json={
            "question": "Is today's weather risky for fungal blight or blast?",
            "crop_slug": "auto",
            "lang": "en",
        },
    )
    assert ask_fb.status_code == 401
    assert ask_fb.json()["error"] == "Please enter your free Gemini API key in Settings to use live AI scanning."

    # Verify X-Gemini-Api-Key header takes priority over .env GEMINI_API_KEY
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyEnvShouldBeOverridden")
    captured_requests.clear()
    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)
    hdr_r = client.post(
        "/api/ask-ai",
        headers={"X-Gemini-Api-Key": "AIzaSyUserHeaderWins"},
        json={"question": "Why are leaves curling?", "crop_slug": "auto", "lang": "en"},
    )
    assert hdr_r.status_code == 200
    assert captured_requests[0]["params"]["key"] == "AIzaSyUserHeaderWins"
    assert orig_key is not None


def test_predict_leaf_optional_file_and_safe_error_responses(client, monkeypatch):
    import httpx
    from app.config import settings
    import app.main as main_mod

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "gemini_api_key", "")

    async def _fail_gemini(self, *args, **kwargs):
        raise RuntimeError("Simulated offline Gemini error")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fail_gemini)

    # 1. /api/predict/leaf works with text question and NO uploaded file (optional file=None)
    r_text = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestHeader"},
        data={
            "question": "Why are my bitter gourd or chilli leaves curling?",
            "crop_slug": "auto",
            "lang": "en",
        },
    )
    assert r_text.status_code == 200
    d_text = r_text.json()
    assert d_text["ai_provider"] == "local-fallback"
    assert "Simulated offline Gemini error" in d_text["ai_error"]
    assert len(d_text["organic_treatment"]) >= 1

    # 2. /api/ask-ai alias works identically when key is provided
    r_alias = client.post(
        "/api/ask-ai",
        headers={"X-Gemini-Api-Key": "AIzaSyTestHeader"},
        json={"question": "How to stop damping-off in nursery trays?", "crop_slug": "green-chilli", "lang": "en"},
    )
    assert r_alias.status_code == 200
    assert "Damping-Off" in r_alias.json()["predicted_class"]

    # 3. RGBA PNG image converts safely to RGB without crashing
    rgba_buf = io.BytesIO()
    Image.new("RGBA", (180, 180), (45, 135, 55, 200)).save(rgba_buf, format="PNG")
    r_rgba = client.post(
        "/api/predict/leaf",
        headers={"X-Gemini-Api-Key": "AIzaSyTestHeader"},
        files={"file": ("rgba_leaf.png", rgba_buf.getvalue(), "image/png")},
        data={"scan_mode": "leaf", "crop_slug": "tomato", "lang": "en"},
    )
    assert r_rgba.status_code == 200
    assert r_rgba.json()["detected_plant"] == "Tomato"

    # 4. Unexpected server exceptions return structured JSON {"error", "type", "detail"} instead of bare 500
    def _boom(*args, **kwargs):
        raise RuntimeError("Simulated vision crash")

    monkeypatch.setattr(main_mod, "_execute_ask_plant", _boom)
    r_err = client.post(
        "/api/ask-ai",
        json={"question": "test crash", "crop_slug": "auto", "lang": "en"},
    )
    assert r_err.status_code == 500
    err_json = r_err.json()
    assert err_json["error"] == "Simulated vision crash"
    assert err_json["type"] == "RuntimeError"


def test_global_exception_handler_returns_json_error(client):
    from fastapi.testclient import TestClient
    from app.main import app

    @app.get("/api/_test-global-boom")
    def _test_global_boom():
        raise ValueError("Simulated uncaught FastAPI crash")

    c = TestClient(app, raise_server_exceptions=False)
    r = c.get("/api/_test-global-boom")
    assert r.status_code == 500
    body = r.json()
    assert body["error"] == "ValueError: Simulated uncaught FastAPI crash"
