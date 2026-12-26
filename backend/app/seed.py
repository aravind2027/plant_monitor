from datetime import date, timedelta
from sqlalchemy.orm import Session

from .config import settings
from .models import (
    Batch,
    CropCycle,
    DiseaseRiskForecast,
    FertilizerRecipe,
    FieldParcel,
    HarvestLog,
    SoilPrepLog,
    StickyTrapLog,
)
from .services.crop_catalog import compute_cycle_stage, compute_expected_dates, get_crop_map
from .services.outbreak_forecaster import get_forecaster
from .services.task_engine import generate_daily_tasks_and_alerts, generate_season_schedule_for_cycle


def seed_initial_data(db: Session) -> None:
    if db.query(Batch).count() > 0:
        return

    today = date.today()

    # 1. Nursery Trial Batches (21 trays x 104 cavities = 2,184 cavities)
    b1 = Batch(
        batch_code="TRIAL-SC132-21T",
        variety_name="Sarpan Chilli-132",
        variety_name_te="సర్పన్ మిరప-132",
        tray_count=21,
        cavities_per_tray=104,
        total_cavities=21 * 104,
        substrate_mix="Cocopeat 60% : Vermicompost 25% : Perlite 15% + Trichoderma",
        substrate_mix_te="కోకోపీట్ 60% : వర్మీకంపోస్ట్ 25% : పెర్లైట్ 15% + ట్రైకోడెర్మా",
        sowing_date=today - timedelta(days=21),
        expected_transplant_date=today + timedelta(days=9),
        germinated_count=2095,
        surviving_healthy_count=2018,
        seed_cost_inr=1450.0,
        media_tray_cost_inr=1180.0,
        input_care_cost_inr=420.0,
        treatment_protocol="Organic: Neem 1500ppm + Banana Peel K + Vermicompost Tea",
        notes="Uniform germination by Day 6; zero damping-off after Onion/Garlic rinse on Day 12.",
        status="hardening",
    )
    b2 = Batch(
        batch_code="TRIAL-VNR145-21T",
        variety_name="VNR-145",
        variety_name_te="వి.ఎన్.ఆర్-145",
        tray_count=21,
        cavities_per_tray=104,
        total_cavities=21 * 104,
        substrate_mix="Cocopeat 65% : Vermicompost 25% : Neem Cake 10%",
        substrate_mix_te="కోకోపీట్ 65% : వర్మీకంపోస్ట్ 25% : వేప పిండి 10%",
        sowing_date=today - timedelta(days=21),
        expected_transplant_date=today + timedelta(days=9),
        germinated_count=2030,
        surviving_healthy_count=1910,
        seed_cost_inr=1620.0,
        media_tray_cost_inr=1180.0,
        input_care_cost_inr=510.0,
        treatment_protocol="Integrated: Vermicompost Tea + Wood Ash + 1x Imidacloprid Border",
        notes="Slightly slower emergence (Day 7); mild thrips curl noticed on outer 2 trays.",
        status="hardening",
    )
    b3 = Batch(
        batch_code="BATCH-SC132-AUG",
        variety_name="Sarpan Chilli-132",
        variety_name_te="సర్పన్ మిరప-132",
        tray_count=15,
        cavities_per_tray=104,
        total_cavities=15 * 104,
        substrate_mix="Cocopeat 60% : Vermicompost 25% : Perlite 15%",
        substrate_mix_te="కోకోపీట్ 60% : వర్మీకంపోస్ట్ 25% : పెర్లైట్ 15%",
        sowing_date=today - timedelta(days=92),
        expected_transplant_date=today - timedelta(days=62),
        actual_transplant_date=today - timedelta(days=60),
        germinated_count=1498,
        surviving_healthy_count=1450,
        seed_cost_inr=1040.0,
        media_tray_cost_inr=860.0,
        input_care_cost_inr=350.0,
        treatment_protocol="Organic Homemade Nutrition + Sticky Traps",
        notes="Transplanted to East Borewell Gunta Plot.",
        status="transplanted",
    )
    db.add_all([b1, b2, b3])
    db.flush()

    # 2. Irrigated Field Parcels (measured in Guntas; 1 Acre = 40 Guntas)
    p1 = FieldParcel(
        parcel_name="East Borewell Plot (Gunta Block A)",
        parcel_name_te="తూర్పు బోర్‌వెల్ మడి (గుంట బ్లాక్ A)",
        area_guntas=12.0,
        variety_name="Sarpan Chilli-132",
        batch_id=b3.id,
        transplant_date=today - timedelta(days=60),
        irrigation_source="Borewell Drip (4 LPH, 2x/week)",
        mulch_type="Silver-Black Plastic Mulch + Non-Woven Cover (first 21d)",
        plant_count=1400,
        field_input_cost_inr=11400.0,
        latitude=settings.default_lat,
        longitude=settings.default_lon,
        status="active",
    )
    p2 = FieldParcel(
        parcel_name="West Tank-Bund Plot (Gunta Block B)",
        parcel_name_te="పడమర చెరువు కట్ట మడి (గుంట బ్లాక్ B)",
        area_guntas=10.0,
        variety_name="VNR-145",
        batch_id=b2.id,
        transplant_date=today - timedelta(days=58),
        irrigation_source="Borewell Drip (4 LPH)",
        mulch_type="Paddy Straw Mulch + Border Marigold Trap Crop",
        plant_count=1180,
        field_input_cost_inr=10850.0,
        latitude=settings.default_lat,
        longitude=settings.default_lon,
        status="active",
    )
    db.add_all([p1, p2])
    db.flush()

    # 3. Harvest Logs for ROI & Gunta Yield comparison
    harvests = [
        HarvestLog(
            client_id="seed-harv-1",
            parcel_id=p1.id,
            harvest_date=today - timedelta(days=14),
            picking_number=1,
            weight_kg=195.0,
            grade="Grade A Dark Green",
            market_price_per_kg=44.0,
            revenue_inr=195.0 * 44.0,
            picking_cost_inr=1400.0,
            notes="First green picking; glossy uniform pods.",
        ),
        HarvestLog(
            client_id="seed-harv-2",
            parcel_id=p1.id,
            harvest_date=today - timedelta(days=4),
            picking_number=2,
            weight_kg=248.0,
            grade="Grade A Dark Green",
            market_price_per_kg=46.0,
            revenue_inr=248.0 * 46.0,
            picking_cost_inr=1650.0,
            notes="Second picking after Banana Peel K foliar boost.",
        ),
        HarvestLog(
            client_id="seed-harv-3",
            parcel_id=p2.id,
            harvest_date=today - timedelta(days=13),
            picking_number=1,
            weight_kg=152.0,
            grade="Grade A Green",
            market_price_per_kg=43.0,
            revenue_inr=152.0 * 43.0,
            picking_cost_inr=1200.0,
            notes="First picking from VNR-145 plot.",
        ),
        HarvestLog(
            client_id="seed-harv-4",
            parcel_id=p2.id,
            harvest_date=today - timedelta(days=3),
            picking_number=2,
            weight_kg=184.0,
            grade="Grade A/B Mix",
            market_price_per_kg=42.0,
            revenue_inr=184.0 * 42.0,
            picking_cost_inr=1350.0,
            notes="Good pod set; minor thrips scarring on 6% pods.",
        ),
    ]
    db.add_all(harvests)

    # 4. Yellow Sticky-Trap Weekly Logs
    traps = [
        StickyTrapLog(
            client_id="seed-trap-1",
            parcel_id=p1.id,
            log_date=today - timedelta(days=7),
            trap_count=4,
            whitefly_count=14,
            thrips_count=18,
            mite_damage_score=2,
            notes="Baseline sticky trap count after neem spray.",
        ),
        StickyTrapLog(
            client_id="seed-trap-2",
            parcel_id=p2.id,
            log_date=today - timedelta(days=2),
            trap_count=4,
            whitefly_count=22,
            thrips_count=26,
            mite_damage_score=3,
            notes="Slight increase in whitefly on windward West edge.",
        ),
    ]
    db.add_all(traps)

    # 5. DIY Homemade Organic Fertilizer Recipes + YouTube Tutorial Hub
    recipes = [
        FertilizerRecipe(
            slug="banana-peel-potassium",
            name="Banana Peel Potassium Extract",
            name_te="అరటి తొక్కల పొటాషియం ద్రావణం",
            stage_fit="Hardening, Flowering & Pod Fill (Day 20+)",
            stage_fit_te="నారు గట్టిపడటం, పూత & కాయ పెరుగుదల (20వ రోజు నుండి)",
            fermentation_hours=48,
            base_unit_type="trays",
            base_unit_value=10.0,
            water_liters_per_base=5.0,
            dilution_ratio="1:10 with clean water",
            dilution_ratio_te="మంచి నీటితో 1:10 నిష్పత్తిలో కలపండి",
            ingredients=[
                {"name": "Ripe Banana Peels (chopped)", "name_te": "పండిన అరటి తొక్కలు (తరిగినవి)", "amount": 500, "unit": "g"},
                {"name": "Organic Jaggery (Bellam)", "name_te": "ఆర్గానిక్ బెల్లం", "amount": 50, "unit": "g"},
                {"name": "Chlorine-free Water", "name_te": "మంచి నీరు", "amount": 5, "unit": "L"},
            ],
            steps=[
                "Chop banana peels into 2 cm pieces and place in a clean plastic bucket.",
                "Dissolve jaggery in 5 L water and pour over peels; cover loosely with cloth.",
                "Stir twice daily for 48 hours in shade until sweet-tangy bubbles appear.",
                "Strain liquid through cotton cloth, dilute 1:10, and mist or drench root zone.",
            ],
            steps_te=[
                "అరటి తొక్కలను 2 సెం.మీ ముక్కలుగా తరిగి శుభ్రమైన బకెట్లో వేయండి.",
                "5 లీటర్ల నీటిలో బెల్లం కరిగించి తొక్కలపై పోసి నూలు గుడ్డతో వదులుగా కప్పండి.",
                "నీడలో 48 గంటల పాటు రోజుకు రెండుసార్లు కలుపుతూ పులియబెట్టండి.",
                "గుడ్డతో వడకట్టి 1:10 నిష్పత్తిలో నీటితో కలిపి వేర్ల వద్ద లేదా ఆకులపై పిచికారీ చేయండి.",
            ],
            benefits="Boosts potassium (K) for thicker stems, flower retention, and glossy dark-green chillies.",
            benefits_te="కాండం బలంగా పెరగడానికి, పూత నిలవడానికి మరియు మిరప కాయలు నిగనిగలాడటానికి పొటాషియం అందిస్తుంది.",
            youtube_video_id="QgNf8QoBttI",
            youtube_title="Homemade Banana Peel Liquid Potassium Fertilizer for Chilli & Vegetables",
            youtube_title_te="మిరప మొక్కలకు ఇంట్లోనే అరటి తొక్కల పొటాషియం ఎరువు తయారీ",
            beneficial_crops=["green-chilli", "tomato", "brinjal", "marigold", "cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd", "chikkudu", "paddy", "corn"],
        ),
        FertilizerRecipe(
            slug="cow-dung-vermicompost-tea",
            name="Cow Dung / Vermicompost Tea",
            name_te="దేశీ ఆవు పేడ / వర్మీకంపోస్ట్ టీ",
            stage_fit="Vegetative Flush & Post-Transplant Root Boost",
            stage_fit_te="ఆకు పెరుగుదల & నాటు వేసిన తర్వాత వేర్ల బలం",
            fermentation_hours=72,
            base_unit_type="gunta",
            base_unit_value=1.0,
            water_liters_per_base=20.0,
            dilution_ratio="1:10 via drip or root drench",
            dilution_ratio_te="డ్రిప్ లేదా వేర్ల వద్ద 1:10 నిష్పత్తిలో వాడండి",
            ingredients=[
                {"name": "Fresh Desi Cow Dung or Vermicompost", "name_te": "తాజా దేశీ ఆవు పేడ లేదా వర్మీకంపోస్ట్", "amount": 2.0, "unit": "kg"},
                {"name": "Jaggery + Besan (Gram Flour)", "name_te": "బెల్లం + శనగపిండి", "amount": 100, "unit": "g"},
                {"name": "Water in Barrel", "name_te": "డ్రమ్ములో నీరు", "amount": 20, "unit": "L"},
            ],
            steps=[
                "Tie vermicompost/cow dung inside a porous gunny cloth bag and suspend in 20 L water.",
                "Add jaggery and besan to feed beneficial rhizosphere microbes.",
                "Stir clockwise 3 minutes morning and evening for 72 hours (or aerate).",
                "Remove bag, dilute 1:10, and apply around root collar or inject into drip venturi.",
            ],
            steps_te=[
                "వర్మీకంపోస్ట్/పేడను గోనె సంచిలో కట్టి 20 లీటర్ల నీటి డ్రమ్ములో వేలాడదీయండి.",
                "సూక్ష్మజీవుల వృద్ధికి బెల్లం మరియు శనగపిండిని నీటిలో కలపండి.",
                "72 గంటల పాటు ఉదయం, సాయంత్రం 3 నిమిషాలు సవ్యదిశలో కలుపుతూ ఉండండి.",
                "సంచిని తీసివేసి 1:10 నిష్పత్తిలో నీటితో కలిపి డ్రిప్ లేదా వేర్ల వద్ద పోయండి.",
            ],
            benefits="Supplies bio-available nitrogen, humic acids, and beneficial microbes for rapid root establishment.",
            benefits_te="నత్రజని, హ్యూమిక్ ఆమ్లాలు మరియు మేలు చేసే సూక్ష్మజీవులను అందించి వేర్లు వేగంగా పెరిగేలా చేస్తుంది.",
            youtube_video_id="m4GVHGUfq3k",
            youtube_title="How to Brew Aerated Vermicompost & Cow Dung Tea for Chilli Nurseries",
            youtube_title_te="మిరప నర్సరీ & పొలానికి వర్మీకంపోస్ట్ టీ తయారీ విధానం",
            beneficial_crops=["amaranthus", "spinach", "green-chilli", "tomato", "brinjal", "bitter-gourd", "ridge-gourd", "paddy", "corn"],
        ),
        FertilizerRecipe(
            slug="chulha-wood-ash-eggshell",
            name="Chulha Wood Ash Potassium Tea & Eggshell Calcium",
            name_te="పొయ్యి బూడిద పొటాషియం టీ & గుడ్డు పెంకుల కాల్షియం",
            stage_fit="Nursery Stem Hardening & Blossom-End Protection",
            stage_fit_te="నారు కాండం గట్టిపడటం & కాల్షియం లోప నివారణ",
            fermentation_hours=48,
            base_unit_type="trays",
            base_unit_value=10.0,
            water_liters_per_base=4.0,
            dilution_ratio="1:15 clear supernatant only",
            dilution_ratio_te="పై తేట నీటిని మాత్రమే 1:15 నిష్పత్తిలో వాడండి",
            ingredients=[
                {"name": "Sieved Hardwood Chulha Ash", "name_te": "జల్లించిన కట్టెల పొయ్యి బూడిద", "amount": 250, "unit": "g"},
                {"name": "Roasted Crushed Eggshells", "name_te": "వేయించి పొడి చేసిన కోడిగుడ్డు పెంకులు", "amount": 60, "unit": "g"},
                {"name": "Lemon Juice / Natural Vinegar", "name_te": "నిమ్మరసం లేదా సహజ వెనిగర్", "amount": 120, "unit": "ml"},
                {"name": "Clean Water", "name_te": "శుభ్రమైన నీరు", "amount": 4, "unit": "L"},
            ],
            steps=[
                "React crushed roasted eggshells with lemon juice/vinegar in a glass jar for 48 hours until fizz stops (makes water-soluble Calcium Acetate).",
                "Separately soak sieved wood ash in 4 L water for 24 hours; let ash settle completely.",
                "Decant ONLY the clear ash water (never mix undiluted ash slurry with acid), dilute 1:15 for K foliar spray.",
                "Use Calcium Acetate separately at 2 ml/L water to stop tip curl and fruit rot.",
            ],
            steps_te=[
                "పొడి చేసిన గుడ్డు పెంకులను నిమ్మరసం/వెనిగర్‌లో 48 గంటలు నానబెట్టి నీటిలో కరిగే కాల్షియం తయారు చేయండి.",
                "విడిగా జల్లించిన బూడిదను 4 లీటర్ల నీటిలో 24 గంటలు నానబెట్టి అడుగుకు చేరే వరకు ఉంచండి.",
                "పై తేట బూడిద నీటిని మాత్రమే 1:15 నిష్పత్తిలో కలిపి పొటాషియం కోసం పిచికారీ చేయండి.",
                "కాల్షియం ద్రావణాన్ని విడిగా లీటర్ నీటికి 2 మి.లీ చొప్పున పిచికారీ చేయండి.",
            ],
            benefits="Hardens cell walls against fungal entry, prevents Ca deficiency curl, and boosts heat tolerance.",
            benefits_te="ఆకు కణాలను దృఢంగా చేసి ఫంగస్ రాకుండా ఆపుతుంది మరియు వేడిని తట్టుకునే శక్తినిస్తుంది.",
            youtube_video_id="dXe3F1ukmQo",
            youtube_title="Water-Soluble Eggshell Calcium & Wood Ash Potassium Homemade Spray",
            youtube_title_te="కోడిగుడ్డు పెంకుల కాల్షియం & పొయ్యి బూడిద ఎరువు తయారీ",
            beneficial_crops=["tomato", "green-chilli", "marigold", "cucumber", "bottle-gourd", "chikkudu", "paddy", "corn"],
        ),
        FertilizerRecipe(
            slug="onion-garlic-antifungal-rinse",
            name="Onion/Garlic Skin Antifungal Rinse",
            name_te="ఉల్లిపాయ / వెల్లుల్లి తొక్కల ఫంగస్ నివారణ కషాయం",
            stage_fit="High-Humidity Nursery & Cercospora Prevention",
            stage_fit_te="అధిక తేమ సమయంలో నారుకుళ్ళు & ఆకుమచ్చ నివారణ",
            fermentation_hours=48,
            base_unit_type="trays",
            base_unit_value=10.0,
            water_liters_per_base=3.0,
            dilution_ratio="1:5 mist spray or collar drench",
            dilution_ratio_te="1:5 నిష్పత్తిలో నీటితో కలిపి పిచికారీ/డ్రెంచింగ్ చేయండి",
            ingredients=[
                {"name": "Dry Red Onion Skins", "name_te": "ఎర్ర ఉల్లిపాయ తొక్కలు", "amount": 150, "unit": "g"},
                {"name": "Crushed Garlic Cloves + Skins", "name_te": "దంచిన వెల్లుల్లి రెబ్బలు & తొక్కలు", "amount": 80, "unit": "g"},
                {"name": "Water", "name_te": "నీరు", "amount": 3, "unit": "L"},
            ],
            steps=[
                "Steep red onion skins and crushed garlic in 3 L water for 48 hours in a covered bucket.",
                "Strain carefully through fine muslin cloth so mist nozzles do not clog.",
                "Dilute 1:5 with water and spray pro-tray stems/collars early morning before humid spells.",
            ],
            steps_te=[
                "ఉల్లిపాయ తొక్కలు మరియు దంచిన వెల్లుల్లిని 3 లీటర్ల నీటిలో 48 గంటలు మూత పెట్టి నానబెట్టండి.",
                "నాజిల్ మూసుకుపోకుండా సన్నని గుడ్డతో జాగ్రత్తగా వడకట్టండి.",
                "1:5 నిష్పత్తిలో నీటితో కలిపి వర్షం/తేమ రాకముందే ఉదయాన్నే మొక్కల మొదళ్ళపై పిచికారీ చేయండి.",
            ],
            benefits="Natural allicin & quercetin bio-fungicide suppresses Pythium damping-off and Cercospora leaf spots.",
            benefits_te="సహజసిద్ధమైన అల్లిసిన్ & క్వెర్సెటిన్ ద్వారా నారుకుళ్ళు మరియు ఆకుమచ్చ తెగుళ్ళను నివారిస్తుంది.",
            youtube_video_id="L3M30lFYaJk",
            youtube_title="Onion Peel & Garlic Natural Fungicide Spray for Seedlings",
            youtube_title_te="నారుమడిలో ఫంగస్ నివారణకు ఉల్లి & వెల్లుల్లి తొక్కల కషాయం",
            beneficial_crops=["green-chilli", "tomato", "brinjal", "marigold", "cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd", "chikkudu", "amaranthus", "spinach", "paddy", "corn"],
        ),
    ]
    db.add_all(recipes)
    db.flush()

    # 6. Seed 7-Day Outbreak Risk Forecast (using Forecaster service)
    forecaster = get_forecaster()
    latest_trap = traps[-1]
    wf_per_trap = latest_trap.whitefly_count / max(1, latest_trap.trap_count)
    th_per_trap = latest_trap.thrips_count / max(1, latest_trap.trap_count)
    scored_days = forecaster.score_7_days(
        latitude=settings.default_lat,
        longitude=settings.default_lon,
        location_name=settings.default_location_name,
        crop_age_days=21,
        whitefly_per_trap=wf_per_trap,
        thrips_per_trap=th_per_trap,
    )
    for row in scored_days:
        db.add(DiseaseRiskForecast(**row))
    db.flush()

    # 7. Seed Multi-Crop Cycles & Stage 1 Soil Prep Logs
    ensure_multi_crop_seeded(db)
    # 8. Generate Daily Tasks & Fermentation/Outbreak Alerts
    generate_daily_tasks_and_alerts(db, today)
    db.commit()


def ensure_multi_crop_seeded(db: Session) -> None:
    """Idempotently seeds multi-crop Gunta parcels, CropCycles, SoilPrepLogs, and recipe crop tags."""
    today = date.today()
    crop_map = get_crop_map()

    # Backfill beneficial_crops on existing FertilizerRecipes if empty
    tag_map = {
        "banana-peel-potassium": ["green-chilli", "tomato", "brinjal", "marigold", "cucumber", "bitter-gourd", "bottle-gourd", "ridge-gourd", "chikkudu"],
        "cow-dung-vermicompost-tea": ["amaranthus", "spinach", "green-chilli", "tomato", "brinjal", "bitter-gourd", "ridge-gourd"],
        "chulha-wood-ash-eggshell": ["tomato", "green-chilli", "marigold", "cucumber", "bottle-gourd", "chikkudu"],
        "onion-garlic-antifungal-rinse": list(crop_map.keys()),
    }
    for r in db.query(FertilizerRecipe).all():
        if not r.beneficial_crops and r.slug in tag_map:
            r.beneficial_crops = tag_map[r.slug]

    if db.query(CropCycle).count() > 0:
        db.commit()
        return

    parcels = db.query(FieldParcel).order_by(FieldParcel.id.asc()).all()
    batches = db.query(Batch).order_by(Batch.id.asc()).all()
    p1 = parcels[0] if parcels else None

    # Create additional Gunta parcels for multi-crop smallholder farm
    extra_parcels = [
        ("North Drip Plot (Gunta Block C)", "ఉత్తర డ్రిప్ మడి (బ్లాక్ C)", 8.0, "tomato", "Arka Rakshak F1", 18.0),
        ("South Raised Bed (Gunta Block D)", "దక్షిణ ఎత్తు మడి (బ్లాక్ D)", 6.0, "cucumber", "Malini Hybrid", 22.0),
        ("Pandal Trellis Plot (Gunta Block E)", "పందిరి మడి (బ్లాక్ E)", 5.0, "ridge-gourd", "Naga F1", 20.0),
        ("Kitchen Leafy Beds (Gunta Block F)", "ఆకుకూరల మడి (బ్లాక్ F)", 4.0, "amaranthus", "Arka Suguna", 16.0),
        ("Border Trap Strip (Gunta Block G)", "సరిహద్దు బంతి మడి (బ్లాక్ G)", 2.0, "marigold", "Pusa Narangi", 16.0),
    ]
    created_parcels = {}
    for pname, pname_te, guntas, cslug, var, bed_h in extra_parcels:
        existing_p = db.query(FieldParcel).filter(FieldParcel.parcel_name == pname).first()
        if not existing_p:
            crop = crop_map[cslug]
            existing_p = FieldParcel(
                parcel_name=pname,
                parcel_name_te=pname_te,
                area_guntas=guntas,
                crop_slug=cslug,
                variety_name=var,
                irrigation_source="Borewell Drip (4 LPH)",
                mulch_type="Raised Bed + Paddy Straw Mulch" if cslug != "amaranthus" else "Fine Tilth Raised Bed",
                soil_type="Red Sandy Loam",
                raised_bed_height_cm=bed_h,
                drainage_status="good",
                plant_count=int(crop["plants_per_gunta"] * guntas),
                field_input_cost_inr=round(guntas * 950.0, 2),
                status="active",
            )
            db.add(existing_p)
            db.flush()
        created_parcels[cslug] = existing_p

    seed_cycles = [
        ("CYC-CHILLI-A", "green-chilli", "Sarpan Chilli-132", p1.id if p1 else created_parcels["tomato"].id, batches[2].id if len(batches) > 2 else None, 12.0, today - timedelta(days=60)),
        ("CYC-TOMATO-C", "tomato", "Arka Rakshak F1", created_parcels["tomato"].id, None, 8.0, today - timedelta(days=34)),
        ("CYC-CUCUMBER-D", "cucumber", "Malini Hybrid", created_parcels["cucumber"].id, None, 6.0, today - timedelta(days=18)),
        ("CYC-RIDGE-E", "ridge-gourd", "Naga F1", created_parcels["ridge-gourd"].id, None, 5.0, today - timedelta(days=26)),
        ("CYC-AMARANTH-F", "amaranthus", "Arka Suguna", created_parcels["amaranthus"].id, None, 4.0, today - timedelta(days=12)),
        ("CYC-MARIGOLD-G", "marigold", "Pusa Narangi", created_parcels["marigold"].id, None, 2.0, today + timedelta(days=5)),  # Currently in Stage 1 Land Prep!
    ]

    for code, cslug, var, pid, bid, guntas, sow_d in seed_cycles:
        crop = crop_map[cslug]
        dates = compute_expected_dates(crop, sow_d)
        cy = CropCycle(
            cycle_code=code,
            crop_slug=cslug,
            crop_name=crop["name"],
            crop_name_te=crop["name_te"],
            variety_name=var,
            parcel_id=pid,
            batch_id=bid,
            planting_method=crop["planting_method"],
            area_guntas=guntas,
            plant_population=int(crop["plants_per_gunta"] * guntas),
            sowing_date=sow_d,
            transplant_date=dates["transplant_date"],
            expected_first_harvest=dates["expected_first_harvest"],
            current_stage=compute_cycle_stage(crop, sow_d, today),
            status="active",
            notes=f"Auto-seeded {crop['name']} trial ({guntas} Guntas).",
        )
        db.add(cy)
        db.flush()

        # Seed Stage 1 Soil Prep & Root-Rot Prevention Log
        db.add(
            SoilPrepLog(
                parcel_id=pid,
                crop_cycle_id=cy.id,
                log_date=sow_d - timedelta(days=5),
                deep_ploughing_done=True,
                solarization_done=True,
                raised_bed_height_cm=18.0 if cslug != "cucumber" else 22.0,
                drainage_ok=True,
                manure_type="Buffalo/Cow Dung" if cslug != "amaranthus" else "Vermicompost",
                manure_kg=round(crop["basal_manure_kg_per_gunta"] * guntas),
                neem_cake_kg=round(crop["neem_cake_kg_per_gunta"] * guntas, 1),
                trichoderma_g=round(crop["trichoderma_g_per_gunta"] * guntas),
                soil_ph=6.4,
                soil_moisture_status="optimal",
                notes="Pre-sowing solarization + Trichoderma root-rot shield applied.",
            )
        )
        db.flush()
        generate_season_schedule_for_cycle(db, cy)

    generate_daily_tasks_and_alerts(db, today)
    db.commit()
