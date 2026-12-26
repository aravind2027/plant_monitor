import json
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def load_crops() -> List[Dict[str, Any]]:
    with open(DATA_DIR / "crops.json", "r", encoding="utf-8") as f:
        return json.load(f)


def get_crop_map() -> Dict[str, Dict[str, Any]]:
    return {c["slug"]: c for c in load_crops()}


def get_crop(slug: str) -> Optional[Dict[str, Any]]:
    return get_crop_map().get(slug)


def load_season_templates() -> Dict[str, Any]:
    with open(DATA_DIR / "seasonTemplates.json", "r", encoding="utf-8") as f:
        return json.load(f)


def compute_cycle_stage(crop: Dict[str, Any], sowing_date: date, today: Optional[date] = None) -> int:
    ref = today or date.today()
    das = (ref - sowing_date).days
    if das < 0:
        return 1  # Land Prep & Root-Rot Prevention (Days -14 to -1)
    tx_days = crop.get("days_to_transplant")
    flower_days = crop.get("days_to_flowering", 40)
    harvest_days = crop.get("days_to_first_harvest", 65)

    if das >= harvest_days:
        return 6  # Harvest & Post-Harvest
    if das >= flower_days:
        return 5  # Flowering & Fruit Set
    if tx_days is not None:
        if das < tx_days - 2:
            return 2  # Seed Treatment & Nursery Pro-Tray
        if das <= tx_days + 7:
            return 3  # Transplanting & Establishment
        return 4      # Vegetative Growth & Resistance
    else:
        if das <= 14:
            return 2  # Direct Sowing & Emergence
        return 4      # Vegetative Growth & Resistance (Direct-sown skips Stage 3)


def compute_expected_dates(crop: Dict[str, Any], sowing_date: date) -> Dict[str, Optional[date]]:
    tx = crop.get("days_to_transplant")
    return {
        "transplant_date": sowing_date + timedelta(days=tx) if tx is not None else None,
        "expected_first_harvest": sowing_date + timedelta(days=crop.get("days_to_first_harvest", 65)),
    }
