from datetime import date, timedelta
from sqlalchemy.orm import Session

from ..models import (
    Alert,
    Batch,
    CropCycle,
    DailyTask,
    DiseaseRiskForecast,
    FertilizerRecipe,
    FieldParcel,
)
from .crop_catalog import compute_cycle_stage, get_crop, get_crop_map, load_season_templates


def _ensure_task(db: Session, client_id: str, **kwargs) -> bool:
    exists = db.query(DailyTask).filter(DailyTask.client_id == client_id).first()
    if exists:
        return False
    db.add(DailyTask(client_id=client_id, **kwargs))
    return True


def _ensure_alert(db: Session, title: str, target_date: date, alert_type: str, **kwargs) -> bool:
    exists = (
        db.query(Alert)
        .filter(Alert.title == title, Alert.target_date == target_date, Alert.alert_type == alert_type)
        .first()
    )
    if exists:
        return False
    db.add(Alert(title=title, target_date=target_date, alert_type=alert_type, **kwargs))
    return True


def generate_season_schedule_for_cycle(db: Session, cycle: CropCycle) -> int:
    """
    Generates the full 6-stage season schedule (from Day -14 Land Prep through Stage 6 Harvest)
    for a CropCycle based on crop profile, Gunta area, and sowing date.
    """
    crop = get_crop(cycle.crop_slug)
    if not crop:
        return 0
    templates = load_season_templates()
    recipes = {r.slug: r for r in db.query(FertilizerRecipe).all()}
    parcel = db.query(FieldParcel).filter(FieldParcel.id == cycle.parcel_id).first()
    parcel_label = parcel.parcel_name if parcel else f"{cycle.area_guntas} Guntas"

    manure_total = round(crop["basal_manure_kg_per_gunta"] * cycle.area_guntas)
    neem_total = round(crop["neem_cake_kg_per_gunta"] * cycle.area_guntas, 1)
    tricho_total = round(crop["trichoderma_g_per_gunta"] * cycle.area_guntas)
    tx_days = crop.get("days_to_transplant")
    flower_days = crop.get("days_to_flowering", 40)
    harvest_days = crop.get("days_to_first_harvest", 65)
    veg_start = (tx_days + 7) if tx_days is not None else 15

    created = 0
    for st in templates["stages"]:
        stage_num = st["stage"]
        if stage_num == 3 and tx_days is None:
            continue  # Direct-sown crops skip Transplanting stage

        for idx, tmpl in enumerate(st["tasks"]):
            if tmpl.get("trellis_only") and not crop.get("needs_trellis"):
                continue

            if "day_offset" in tmpl:
                task_day = cycle.sowing_date + timedelta(days=tmpl["day_offset"])
            elif "day_offset_from_transplant" in tmpl and tx_days is not None:
                task_day = cycle.sowing_date + timedelta(days=tx_days + tmpl["day_offset_from_transplant"])
            elif "day_offset_from_veg" in tmpl:
                task_day = cycle.sowing_date + timedelta(days=veg_start + tmpl["day_offset_from_veg"])
            elif "day_offset_from_flower" in tmpl:
                task_day = cycle.sowing_date + timedelta(days=flower_days + tmpl["day_offset_from_flower"])
            elif "day_offset_from_harvest" in tmpl:
                task_day = cycle.sowing_date + timedelta(days=harvest_days + tmpl["day_offset_from_harvest"])
            else:
                task_day = cycle.sowing_date

            desc = tmpl["description"]
            desc_te = tmpl["description_te"]
            if stage_num == 1 and idx == 2:
                desc = (
                    f"Mix {manure_total} kg decomposed manure + {neem_total} kg neem cake + "
                    f"{tricho_total} g Trichoderma viride for {cycle.area_guntas} Guntas; verify pH 6.0–6.8."
                )
                desc_te = (
                    f"{cycle.area_guntas} గుంటలకు {manure_total} కిలోల పశువుల ఎరువు + {neem_total} కిలోల వేప పిండి + "
                    f"{tricho_total} గ్రా ట్రైకోడెర్మా కలిపి pH 6.0–6.8 తనిఖీ చేయండి."
                )

            recipe_id = None
            if "Banana" in tmpl["title"] and "banana-peel-potassium" in recipes:
                recipe_id = recipes["banana-peel-potassium"].id
            elif "Vermicompost" in tmpl["title"] and "cow-dung-vermicompost-tea" in recipes:
                recipe_id = recipes["cow-dung-vermicompost-tea"].id

            cid = f"cycle-{cycle.id}-s{stage_num}-t{idx}"
            if _ensure_task(
                db,
                client_id=cid,
                title=f"[{crop['name']}] {tmpl['title']} — {parcel_label}",
                title_te=f"[{crop['name_te']}] {tmpl['title_te']} — {parcel.parcel_name_te or parcel_label if parcel else parcel_label}",
                description=desc,
                description_te=desc_te,
                task_date=task_day,
                shift=tmpl.get("shift", "morning"),
                category=tmpl.get("category", "routine"),
                priority="high" if tmpl.get("priority_tag") in ("urgent_disease", "land_prep") else "normal",
                priority_tag=tmpl.get("priority_tag", "routine"),
                stage_number=stage_num,
                crop_slug=cycle.crop_slug,
                crop_name=crop["name"],
                step_key="",
                das=f"Day {(task_day - cycle.sowing_date).days}",
                parcel_name=parcel_label,
                scale_unit="guntas",
                scale_value=float(cycle.area_guntas),
                lead_time_hours=tmpl.get("lead_time_hours", 0),
                source="stage_engine",
                parcel_id=cycle.parcel_id,
                crop_cycle_id=cycle.id,
                recipe_id=recipe_id,
            ):
                created += 1

    db.commit()
    return created


def generate_daily_tasks_and_alerts(db: Session, target_date: date | None = None) -> dict:
    """
    Merges stage-aware daily tasks across ALL active multi-crop cycles & nursery batches,
    generates 48-72h fermentation prep alerts, and checks Open-Meteo 7-day weather against
    active crop types for 24-48h Root-Rot & Disease Early Warnings.
    """
    today = target_date or date.today()
    created_tasks = 0
    created_alerts = 0

    crop_map = get_crop_map()
    batches = db.query(Batch).all()
    cycles = db.query(CropCycle).filter(CropCycle.status == "active").all()
    recipes = {r.slug: r for r in db.query(FertilizerRecipe).all()}
    today_fc = (
        db.query(DiseaseRiskForecast)
        .filter(DiseaseRiskForecast.forecast_date == today)
        .first()
    )
    rain_today = today_fc.rain_mm if today_fc else 0.0
    tmax_today = today_fc.temp_max_c if today_fc else 31.0

    # 1. Pro-tray nursery misting & hardening tasks for active nursery batches
    for b in batches:
        age = max(1, (today - b.sowing_date).days)
        if b.status in ("nursery", "hardening"):
            if _ensure_task(
                db,
                client_id=f"auto-mist-am-{today.isoformat()}-{b.id}",
                title=f"Morning Mist Watering ({b.batch_code}: {b.tray_count} trays)",
                title_te=f"ఉదయం తేలికపాటి నీటి తుంపర ({b.batch_code}: {b.tray_count} ట్రేలు)",
                description=f"Fine rose-can mist across {b.tray_count}×{b.cavities_per_tray} pro-trays ({b.variety_name}).",
                description_te=f"{b.tray_count}×{b.cavities_per_tray} ప్రో-ట్రేలపై ({b.variety_name}) సన్నని నీటి తుంపర చల్లండి.",
                task_date=today,
                shift="morning",
                category="irrigation",
                priority="high",
                priority_tag="routine",
                stage_number=2,
                crop_slug="green-chilli",
                crop_name="Green Chilli",
                step_key="npk-foliar-spray" if age >= 12 else "protray-sowing",
                das=f"Day {age}",
                parcel_name=f"{b.batch_code} ({b.variety_name})",
                scale_unit="trays",
                scale_value=float(b.tray_count),
                source="stage_engine",
                batch_id=b.id,
            ):
                created_tasks += 1

            if age >= 20:
                harden_key = "hole-trichoderma-drench" if age >= 28 else "banana-peel-ash"
                if _ensure_task(
                    db,
                    client_id=f"auto-harden-{today.isoformat()}-{b.id}",
                    title=f"Hardening-Off Sunlight Exposure ({b.batch_code}, Day {age})",
                    title_te=f"నారు గట్టిపరిచే ఎండ అలవాటు ({b.batch_code}, {age}వ రోజు)",
                    description="Expose pro-trays to 4 hours morning sun and reduce evening misting before transplanting.",
                    description_te="నాటడానికి ముందు నారు దృఢంగా మారడానికి 4 గంటలు ఉదయం ఎండలో ఉంచండి.",
                    task_date=today,
                    shift="evening",
                    category="cover",
                    priority="high",
                    priority_tag="routine",
                    stage_number=3,
                    crop_slug="green-chilli",
                    crop_name="Green Chilli",
                    step_key=harden_key,
                    das=f"Day {age}",
                    parcel_name=f"{b.batch_code} ({b.variety_name})",
                    scale_unit="trays",
                    scale_value=float(b.tray_count),
                    source="stage_engine",
                    batch_id=b.id,
                ):
                    created_tasks += 1

    # 2. Multi-crop daily tasks across every active CropCycle (based on DAS / DAT & Stage 1..6)
    active_cucurbits = []
    active_solanaceae = []
    active_paddy = []
    active_corn = []
    for cy in cycles:
        crop = crop_map.get(cy.crop_slug)
        if not crop:
            continue
        cy.current_stage = compute_cycle_stage(crop, cy.sowing_date, today)
        das = (today - cy.sowing_date).days
        parcel = db.query(FieldParcel).filter(FieldParcel.id == cy.parcel_id).first()
        p_name = parcel.parcel_name if parcel else f"Parcel #{cy.parcel_id}"
        p_name_te = parcel.parcel_name_te if (parcel and parcel.parcel_name_te) else p_name

        if cy.crop_slug in ("cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd"):
            active_cucurbits.append(crop["name"])
        if cy.crop_slug in ("green-chilli", "tomato", "brinjal"):
            active_solanaceae.append(crop["name"])
        if cy.crop_slug == "paddy":
            active_paddy.append(p_name)
        if cy.crop_slug == "corn":
            active_corn.append(p_name)

        prep_step_key = (
            "land-puddling"
            if cy.crop_slug == "paddy"
            else "ridge-furrow-prep"
            if cy.crop_slug == "corn"
            else "soil-solarization"
            if cy.crop_slug == "green-chilli"
            else "step-2-pre-sowing-soil-prep"
        )
        if cy.current_stage == 1:
            if _ensure_task(
                db,
                client_id=f"auto-cy-prep-{today.isoformat()}-{cy.id}",
                title=f"[{crop['name']}] Land Prep & Root-Rot Bed Check — {p_name} (Day {das})",
                title_te=f"[{crop['name_te']}] భూమి తయారీ & ఎత్తు మళ్ళ తనిఖీ — {p_name_te} ({das}వ రోజు)",
                description=f"Verify raised bed drainage & mix basal {crop['basal_manure_kg_per_gunta']*cy.area_guntas:.0f} kg manure + Trichoderma.",
                description_te="ఎత్తు మళ్ళలో నీరు నిలవకుండా చూసి పశువుల ఎరువు + ట్రైకోడెర్మా కలపండి.",
                task_date=today,
                shift="morning",
                category="land_prep",
                priority="high",
                priority_tag="land_prep",
                stage_number=1,
                crop_slug=cy.crop_slug,
                crop_name=crop["name"],
                step_key=prep_step_key,
                das=f"Day {das}",
                parcel_name=p_name,
                scale_unit="guntas",
                scale_value=float(cy.area_guntas),
                source="stage_engine",
                parcel_id=cy.parcel_id,
                crop_cycle_id=cy.id,
            ):
                created_tasks += 1
        else:
            if rain_today >= 5.0:
                irrig_title = f"[{crop['name']}] Rain ({rain_today}mm): Pause Borewell Drip — {p_name}"
                irrig_title_te = f"[{crop['name_te']}] వర్షం ({rain_today}mm): డ్రిప్ నీరు ఆపండి — {p_name_te}"
                irrig_desc = f"Pause borewell irrigation today; inspect raised beds & drainage furrows (DAS {das})."
                irrig_desc_te = "వర్షం ఉన్నందున బోర్‌వెల్ డ్రిప్ ఆపి ఎత్తు మళ్ళలో నీరు నిలవకుండా చూడండి."
                irrig_prio = "high"
                irrig_tag = "urgent_disease"
            elif tmax_today >= 35.0:
                irrig_title = f"[{crop['name']}] Heat ({tmax_today}°C): Shorten Drip Interval — {p_name}"
                irrig_title_te = f"[{crop['name_te']}] ఎండ ({tmax_today}°C): తక్కువ వ్యవధిలో డ్రిప్ ఇవ్వండి — {p_name_te}"
                irrig_desc = f"Shorten borewell drip interval (morning + light evening cooling) to prevent blossom drop (DAS {das})."
                irrig_desc_te = "ఎండ ఎక్కువగా ఉన్నందున ఉదయం & సాయంత్రం తక్కువ వ్యవధిలో డ్రిప్ నీరు ఇవ్వండి."
                irrig_prio = "high"
                irrig_tag = "routine"
            else:
                irrig_title = f"[{crop['name']}] Borewell Drip & Canopy Inspection — {p_name} (DAS {das})"
                irrig_title_te = f"[{crop['name_te']}] డ్రిప్ నీటిపారుదల & ఆకు తనిఖీ — {p_name_te} (DAS {das})"
                irrig_desc = f"Stage {cy.current_stage} check ({cy.area_guntas} Guntas). Inspect leaf undersides for early {crop['vulnerabilities'][0]}."
                irrig_desc_te = f"దశ {cy.current_stage} తనిఖీ ({cy.area_guntas} గుంటలు). {crop['vulnerabilities_te'][0]} లక్షణాలు ఉన్నాయో చూడండి."
                irrig_prio = "normal"
                irrig_tag = "routine"

            irrig_step_key = (
                "drain-water-harvest"
                if (rain_today >= 5.0 and cy.crop_slug == "paddy")
                else "awd-tillering-feed"
                if cy.crop_slug == "paddy"
                else "tasseling-silking-irrigation"
                if (cy.crop_slug == "corn" and tmax_today >= 35.0)
                else "milk-stage-moisture"
                if cy.crop_slug == "corn"
                else "hole-trichoderma-drench"
                if cy.crop_slug == "green-chilli"
                else ""
            )

            if _ensure_task(
                db,
                client_id=f"auto-cy-irrig-{today.isoformat()}-{cy.id}",
                title=irrig_title,
                title_te=irrig_title_te,
                description=irrig_desc,
                description_te=irrig_desc_te,
                task_date=today,
                shift="morning",
                category="irrigation",
                priority=irrig_prio,
                priority_tag=irrig_tag,
                stage_number=cy.current_stage,
                crop_slug=cy.crop_slug,
                crop_name=crop["name"],
                step_key=irrig_step_key,
                das=f"Day {das}",
                parcel_name=p_name,
                scale_unit="guntas",
                scale_value=float(cy.area_guntas),
                source="stage_engine",
                parcel_id=cy.parcel_id,
                crop_cycle_id=cy.id,
            ):
                created_tasks += 1

        if cy.crop_slug == "corn" and 12 <= das <= 45:
            if _ensure_task(
                db,
                client_id=f"auto-corn-faw-{today.isoformat()}-{cy.id}",
                title=f"[Corn (Maize)] FAW Whorl Check & Nimbecidine Guard — {p_name} (DAS {das})",
                title_te=f"[మొక్కజొన్న] కత్తెర పురుగు (FAW) సుడి తనిఖీ — {p_name_te} (DAS {das})",
                description="Inspect central whorls for papery scraping or sawdust frass; spray Nimbecidine 300 PPM @ 5 ml/L inside whorls if found.",
                description_te="లేత సుడిలో కత్తెర పురుగు రంధ్రాలు ఉన్నాయో చూసి అవసరమైతే నింబిసిడిన్ 5 మి.లీ/లీ సుడిలో పిచికారీ చేయండి.",
                task_date=today,
                shift="evening",
                category="spray",
                priority="high",
                priority_tag="urgent_disease",
                stage_number=cy.current_stage,
                crop_slug="corn",
                crop_name=crop["name"],
                step_key="whorl-neem-spray",
                das=f"Day {das}",
                parcel_name=p_name,
                scale_unit="guntas",
                scale_value=float(cy.area_guntas),
                source="stage_engine",
                parcel_id=cy.parcel_id,
                crop_cycle_id=cy.id,
            ):
                created_tasks += 1

        if cy.current_stage in (4, 5) and crop.get("needs_trellis"):
            if _ensure_task(
                db,
                client_id=f"auto-cy-trellis-{today.isoformat()}-{cy.id}",
                title=f"[{crop['name']}] Tie Vines / Check Staking — {p_name}",
                title_te=f"[{crop['name_te']}] తీగలు పందిరికి కట్టండి — {p_name_te}",
                description="Keep vines & lower fruits lifted off damp soil to prevent fungal rot.",
                description_te="కాయలు మరియు తీగలు తడి నేలకు తగలకుండా పందిరిపైకి ఎక్కించండి.",
                task_date=today,
                shift="evening",
                category="cover",
                priority="normal",
                priority_tag="routine",
                stage_number=cy.current_stage,
                crop_slug=cy.crop_slug,
                crop_name=crop["name"],
                step_key="staking-trellis" if cy.crop_slug == "tomato" else "",
                das=f"Day {das}",
                parcel_name=p_name,
                scale_unit="guntas",
                scale_value=float(cy.area_guntas),
                source="stage_engine",
                parcel_id=cy.parcel_id,
                crop_cycle_id=cy.id,
            ):
                created_tasks += 1

    # 3. Fermentation Lead-Time Alerts (48-72 hours ahead)
    banana_recipe = recipes.get("banana-peel-potassium")
    vermi_recipe = recipes.get("cow-dung-vermicompost-tea")
    if banana_recipe:
        if _ensure_task(
            db,
            client_id=f"auto-ferm-banana-{today.isoformat()}",
            title="Start Soaking Banana Peels (48h Lead-Time Prep)",
            title_te="అరటి తొక్కల నానబెట్టడం ప్రారంభించండి (48గం ముందస్తు తయారీ)",
            description="Chop and soak banana peels + jaggery today so Potassium Extract is ready for flowering Chilli, Tomato & Gourds in 48h.",
            description_te="మిరప, టమాటా & తీగ జాతి పంటల కోసం 48 గంటల ముందే అరటి తొక్కలు నానబెట్టండి.",
            task_date=today,
            shift="evening",
            category="fermentation",
            priority="high",
            priority_tag="feeding",
            stage_number=5,
            crop_slug="all",
            lead_time_hours=48,
            source="fermentation",
            recipe_id=banana_recipe.id,
        ):
            created_tasks += 1
        if _ensure_alert(
            db,
            title="48h Fermentation Prep: Banana Peel Potassium",
            title_te="48 గంటల ముందస్తు హెచ్చరిక: అరటి తొక్కల పొటాషియం",
            message="Scheduled feeding in 48 hours for fruiting Chilli, Tomato & Gourds. Start soaking chopped banana peels today.",
            message_te="మిరప, టమాటా & తీగ జాతి పంటలకు 48 గంటల్లో పోషక పిచికారీ ఉంది. ఈరోజే అరటి తొక్కలు నానబెట్టండి.",
            alert_type="fermentation",
            severity="moderate",
            crop_slug="green-chilli",
            target_date=today + timedelta(days=2),
            lead_hours=48,
            action_label="Open Recipe & Timer",
            action_label_te="రెసిపీ & టైమర్ తెరవండి",
        ):
            created_alerts += 1

    if vermi_recipe:
        if _ensure_alert(
            db,
            title="72h Brew Alert: Cow Dung / Vermicompost Tea",
            title_te="72 గంటల ముందస్తు హెచ్చరిక: పేడ / వర్మీకంపోస్ట్ టీ",
            message="Begin aerating Vermicompost/Cow Dung Tea bag today for Amaranthus, Spinach & Vegetative beds in 72 hours.",
            message_te="తోటకూర, పాలకూర & కూరగాయల మళ్ళకు 72 గంటల్లో అందించడానికి వర్మీకంపోస్ట్ టీ తయారీని ఈరోజే ప్రారంభించండి.",
            alert_type="fermentation",
            severity="info",
            crop_slug="amaranthus",
            target_date=today + timedelta(days=3),
            lead_hours=72,
            action_label="Start 72h Timer",
            action_label_te="72గం టైమర్ ప్రారంభించండి",
        ):
            created_alerts += 1

    # 4. Open-Meteo 24-48h Root-Rot & Crop-Aware Disease Early Warnings
    window_end = today + timedelta(days=2)
    risky_days = (
        db.query(DiseaseRiskForecast)
        .filter(DiseaseRiskForecast.forecast_date >= today, DiseaseRiskForecast.forecast_date <= window_end)
        .order_by(DiseaseRiskForecast.forecast_date.asc())
        .all()
    )
    for rf in risky_days:
        lead_hrs = max(24, (rf.forecast_date - today).days * 24)

        if rf.rain_mm >= 8.0 or rf.damping_off_level == "High":
            if _ensure_alert(
                db,
                title=f"Root-Rot & Rain Alert ({rf.forecast_date.isoformat()})",
                title_te=f"భారీ వర్షం & వేరు కుళ్ళు హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=(
                    f"Rain {rf.rain_mm}mm & {rf.humidity_pct}% RH expected. Pause borewell irrigation and inspect raised beds "
                    "for root-rot waterlogging across all plots."
                ),
                message_te=(
                    f"{rf.rain_mm} మి.మీ వర్షం & {rf.humidity_pct}% తేమ ఉంది. బోర్‌వెల్ నీరు ఆపి ఎత్తు మళ్ళలో నీరు నిలవకుండా చూడండి."
                ),
                alert_type="root_rot",
                severity="high",
                crop_slug="all",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="Check Drainage Tasks",
                action_label_te="డ్రైనేజీ పనులు చూడండి",
            ):
                created_alerts += 1
            if _ensure_task(
                db,
                client_id=f"auto-rootrot-{rf.forecast_date.isoformat()}",
                title=f"Pause Irrigation & Clear Raised-Bed Drainage ({rf.forecast_date.isoformat()})",
                title_te=f"నీరు ఆపి ఎత్తు మళ్ళ కాలువలు శుభ్రం చేయండి ({rf.forecast_date.isoformat()})",
                description="Prevent root-rot waterlogging ahead of rain/high humidity; spot-drench Trichoderma or Onion/Garlic rinse.",
                description_te="వర్షానికి ముందు ఎత్తు మళ్ళలో నీరు నిలవకుండా కాలువలు తెరిచి ట్రైకోడెర్మా డ్రెంచింగ్ చేయండి.",
                task_date=today,
                shift="morning",
                category="land_prep",
                priority="high",
                priority_tag="urgent_disease",
                stage_number=1,
                crop_slug="all",
                lead_time_hours=lead_hrs,
                source="outbreak_forecast",
            ):
                created_tasks += 1

        if (rf.humidity_pct >= 78.0 or rf.fungal_spot_level == "High") and active_cucurbits:
            cuc_list = ", ".join(dict.fromkeys(active_cucurbits))
            if _ensure_alert(
                db,
                title=f"Mildew Humidity Spike: {cuc_list} ({rf.forecast_date.isoformat()})",
                title_te=f"అధిక తేమ బూజు తెగులు హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"RH {rf.humidity_pct}% & {rf.leaf_wetness_hours}h leaf wetness: preventive Trichoderma/neem spray due for {cuc_list}.",
                message_te=f"తేమ {rf.humidity_pct}% ఉన్నందున {cuc_list} పంటలపై ట్రైకోడెర్మా/వేప నూనె నివారణ పిచికారీ చేయండి.",
                alert_type="outbreak",
                severity="high",
                crop_slug="cucumber",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="View Spray Task",
                action_label_te="పిచికారీ పని చూడండి",
            ):
                created_alerts += 1
            if _ensure_task(
                db,
                client_id=f"auto-mildew-{rf.forecast_date.isoformat()}",
                title=f"Preventive Trichoderma/Neem Spray for {cuc_list}",
                title_te=f"{cuc_list} పై బూజు తెగులు నివారణ పిచికారీ",
                description="Spray Trichoderma (5 g/L) or Neem Oil + Onion/Garlic rinse before humid spell peaks.",
                description_te="తేమ పెరగకముందే ట్రైకోడెర్మా (5 గ్రా/లీ) లేదా వేప నూనె పిచికారీ చేయండి.",
                task_date=today,
                shift="evening",
                category="spray",
                priority="high",
                priority_tag="urgent_disease",
                stage_number=4,
                crop_slug="cucumber",
                lead_time_hours=lead_hrs,
                source="outbreak_forecast",
            ):
                created_tasks += 1

        if rf.clcv_vector_level == "High" and active_solanaceae:
            sol_list = ", ".join(dict.fromkeys(active_solanaceae))
            if _ensure_alert(
                db,
                title=f"Whitefly/Thrips CLCV Surge: {sol_list} ({rf.forecast_date.isoformat()})",
                title_te=f"తెల్లదోమ / ఆకు ముడత హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"Warm {rf.temp_max_c}°C + sticky traps ({rf.whitefly_per_trap}/trap). Spray Neem Oil 3 ml/L on {sol_list}.",
                message_te=f"ఉష్ణోగ్రత {rf.temp_max_c}°C ఉంది. {sol_list} ఆకుల అడుగున వేప నూనె 3 మి.లీ/లీటర్ పిచికారీ చేయండి.",
                alert_type="outbreak",
                severity="high",
                crop_slug="green-chilli",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="Schedule Neem Spray",
                action_label_te="వేప పిచికారీ చూడండి",
            ):
                created_alerts += 1

        if active_paddy and rf.rain_mm >= 8.0:
            paddy_plots = ", ".join(dict.fromkeys(active_paddy))
            if _ensure_alert(
                db,
                title=f"Paddy Drainage Alert ({rf.forecast_date.isoformat()})",
                title_te=f"వరి పొలం ముంపు & డ్రైనేజీ హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"Heavy rain ({rf.rain_mm}mm) ahead for {paddy_plots}. Open bund outlets to keep water below 5 cm and protect young nursery beds.",
                message_te=f"{rf.rain_mm} మి.మీ భారీ వర్షం ఉంది ({paddy_plots}). నారుమడి & పొలం మునగకుండా గట్ల తూములు తెరవండి.",
                alert_type="root_rot",
                severity="high",
                crop_slug="paddy",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="Open Paddy Tasks",
                action_label_te="వరి పనులు చూడండి",
            ):
                created_alerts += 1
            if _ensure_task(
                db,
                client_id=f"auto-paddy-drain-{rf.forecast_date.isoformat()}",
                title=f"[Paddy] Drain Excess Rainwater (<5 cm) & Check Bunds ({rf.forecast_date.isoformat()})",
                title_te=f"[వరి] అదనపు వర్షపు నీరు (<5 సెం.మీ) తీసివేయండి ({rf.forecast_date.isoformat()})",
                description="Open bund outlets ahead of heavy rain so paddy seedlings & tillers do not submerge.",
                description_te="భారీ వర్షానికి ముందు నారుమడి మునగకుండా గట్ల తూములు తెరిచి నీరు బయటకు పంపండి.",
                task_date=today,
                shift="morning",
                category="irrigation",
                priority="high",
                priority_tag="urgent_disease",
                stage_number=4,
                crop_slug="paddy",
                crop_name="Paddy (Rice)",
                step_key="drain-water-harvest",
                das=rf.forecast_date.isoformat(),
                parcel_name=paddy_plots,
                scale_unit="guntas",
                scale_value=10.0,
                lead_time_hours=lead_hrs,
                source="outbreak_forecast",
            ):
                created_tasks += 1

        if active_paddy and rf.humidity_pct > 85.0:
            paddy_plots = ", ".join(dict.fromkeys(active_paddy))
            if _ensure_alert(
                db,
                title=f"Paddy Blast Risk (>85% Humidity): {rf.forecast_date.isoformat()}",
                title_te=f"వరి అగ్గి తెగులు (Blast) హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"RH {rf.humidity_pct}% creates high Magnaporthe Blast risk in {paddy_plots}. Pause extra Urea & spray Pseudomonas / Onion-Garlic rinse (or Tricyclazole after 4 PM).",
                message_te=f"తేమ {rf.humidity_pct}% దాటినందున అగ్గి తెగులు ప్రమాదం ఉంది ({paddy_plots}). యూరియా ఆపి సాయంత్రం 4 తర్వాత నివారణ పిచికారీ చేయండి.",
                alert_type="outbreak",
                severity="high",
                crop_slug="paddy",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="View Blast Prevention",
                action_label_te="అగ్గి తెగులు నివారణ",
            ):
                created_alerts += 1
            if _ensure_task(
                db,
                client_id=f"auto-paddy-blast-{rf.forecast_date.isoformat()}",
                title=f"[Paddy] Preventive Blast Spray (After 4 PM, RH {rf.humidity_pct}%)",
                title_te=f"[వరి] అగ్గి తెగులు నివారణ పిచికారీ (సాయంత్రం 4 తర్వాత)",
                description="High humidity >85%: spray Onion/Garlic rinse (1:5) + Pseudomonas 10 g/L (or Tricyclazole 0.6 g/L if lesions present) post-4 PM.",
                description_te="తేమ 85% దాటింది: సాయంత్రం 4 తర్వాత ఉల్లి/వెల్లుల్లి కషాయం + సూడోమోనాస్ లేదా ట్రైసైక్లాజోల్ పిచికారీ చేయండి.",
                task_date=today,
                shift="evening",
                category="spray",
                priority="high",
                priority_tag="urgent_disease",
                stage_number=5,
                crop_slug="paddy",
                crop_name="Paddy (Rice)",
                step_key="booting-flowering-check",
                das=rf.forecast_date.isoformat(),
                parcel_name=paddy_plots,
                scale_unit="guntas",
                scale_value=10.0,
                lead_time_hours=lead_hrs,
                source="outbreak_forecast",
            ):
                created_tasks += 1

        if active_corn and rf.temp_max_c > 35.0:
            corn_plots = ", ".join(dict.fromkeys(active_corn))
            if _ensure_alert(
                db,
                title=f"Corn High Heat (>35°C) Silking Alert ({rf.forecast_date.isoformat()})",
                title_te=f"మొక్కజొన్న అధిక వేడి (>35°C) పూత/పీచు హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"Max {rf.temp_max_c}°C forecast for {corn_plots}: heat & dry wind reduce maize pollination. Irrigate furrows early morning & avoid stress at tasseling/silking.",
                message_te=f"ఉష్ణోగ్రత {rf.temp_max_c}°C ఉంది ({corn_plots}). పూత & పీచు ఎండిపోకుండా ఉదయాన్నే కాలువల్లో తడి ఇవ్వండి.",
                alert_type="outbreak",
                severity="high",
                crop_slug="corn",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="Check Corn Watering",
                action_label_te="నీటి తడి చూడండి",
            ):
                created_alerts += 1

        if active_corn and rf.rain_mm < 5.0 and rf.temp_max_c >= 29.0:
            corn_plots = ", ".join(dict.fromkeys(active_corn))
            if _ensure_alert(
                db,
                title=f"Corn Fall Armyworm Whorl Check ({rf.forecast_date.isoformat()})",
                title_te=f"మొక్కజొన్న కత్తెర పురుగు సుడి తనిఖీ హెచ్చరిక ({rf.forecast_date.isoformat()})",
                message=f"Dry warm weather ({rf.temp_max_c}°C) favors Fall Armyworm moth egg-laying in {corn_plots}. Inspect central whorls & ready Nimbecidine 300 PPM @ 5 ml/L.",
                message_te=f"పొడి వేడి వాతావరణం ({rf.temp_max_c}°C) కత్తెర పురుగుకు అనుకూలం ({corn_plots}). లేత సుడిని పరిశీలించి నింబిసిడిన్ 5 మి.లీ/లీ సిద్ధం చేయండి.",
                alert_type="outbreak",
                severity="moderate",
                crop_slug="corn",
                target_date=rf.forecast_date,
                lead_hours=lead_hrs,
                action_label="Inspect Corn Whorls",
                action_label_te="సుడి తనిఖీ చేయండి",
            ):
                created_alerts += 1

    db.commit()
    return {"created_tasks": created_tasks, "created_alerts": created_alerts}
