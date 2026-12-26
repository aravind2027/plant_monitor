import pickle
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Tuple

import httpx
import numpy as np
from sklearn.ensemble import RandomForestClassifier
try:
    from xgboost import XGBClassifier
    HAS_XGB = True
except Exception:
    HAS_XGB = False

from ..config import settings


def _risk_level(score: float) -> str:
    if score >= 65.0:
        return "High"
    if score >= 35.0:
        return "Moderate"
    return "Low"


class OutbreakForecasterService:
    """
    Combines Open-Meteo 7-day weather (temp, humidity, rain, leaf-wetness proxy)
    with crop age and yellow sticky-trap pest counts using XGBoost / Random Forest + domain rules.
    """

    def __init__(self):
        self.model_path = Path(settings.risk_model_path)
        self.models: Dict[str, Any] = {}
        self._load_or_train_models()

    def _generate_training_data(self, n_samples: int = 1200) -> Tuple[np.ndarray, Dict[str, np.ndarray]]:
        rng = np.random.default_rng(42)
        temp_max = rng.uniform(22.0, 41.0, n_samples)
        temp_min = temp_max - rng.uniform(6.0, 14.0, n_samples)
        humidity = rng.uniform(35.0, 96.0, n_samples)
        rain = np.where(rng.random(n_samples) > 0.62, rng.exponential(12.0, n_samples), 0.0)
        leaf_wetness = np.clip((humidity - 65.0) * 0.28 + rain * 0.45 + rng.normal(0, 1.0, n_samples), 0.0, 20.0)
        crop_age = rng.integers(1, 95, n_samples).astype(float)
        whitefly = rng.uniform(0.0, 18.0, n_samples)
        thrips = rng.uniform(0.0, 22.0, n_samples)

        X = np.column_stack([temp_max, temp_min, humidity, rain, leaf_wetness, crop_age, whitefly, thrips])

        # Damping-off: nursery seedlings (age <= 28) + high humidity + high leaf wetness / rain
        damp_logit = (
            (crop_age <= 26) * 1.8
            + (humidity - 74.0) * 0.09
            + leaf_wetness * 0.22
            + (rain > 4.0) * 1.1
            - 2.6
        )
        y_damping = (damp_logit > 0.3).astype(int)

        # Thrips / Whitefly CLCV Vector Surge: warm temp (27-38C), lower rain, elevated sticky trap counts
        clcv_logit = (
            (temp_max - 27.0) * 0.16
            + whitefly * 0.24
            + thrips * 0.18
            - (rain > 8.0) * 1.3
            - 2.4
        )
        y_clcv = (clcv_logit > 0.3).astype(int)

        # Fungal Leaf Spot (Cercospora / Anthracnose): warm & humid + prolonged leaf wetness
        fungal_logit = (
            (humidity - 70.0) * 0.08
            + leaf_wetness * 0.25
            + ((temp_max >= 25.0) & (temp_max <= 35.0)) * 0.9
            + (crop_age > 20) * 0.7
            - 2.8
        )
        y_fungal = (fungal_logit > 0.3).astype(int)

        return X, {
            "damping_off": y_damping,
            "clcv_vector": y_clcv,
            "fungal_spot": y_fungal,
        }

    def _load_or_train_models(self):
        self.model_path.parent.mkdir(parents=True, exist_ok=True)
        if self.model_path.exists():
            try:
                with open(self.model_path, "rb") as f:
                    self.models = pickle.load(f)
                return
            except Exception:
                pass

        X, targets = self._generate_training_data()
        trained: Dict[str, Any] = {}
        for key, y in targets.items():
            if HAS_XGB:
                clf = XGBClassifier(
                    n_estimators=80,
                    max_depth=4,
                    learning_rate=0.08,
                    eval_metric="logloss",
                    random_state=42,
                )
            else:
                clf = RandomForestClassifier(n_estimators=100, max_depth=6, random_state=42)
            clf.fit(X, y)
            trained[key] = clf

        # Also keep a scikit-learn RandomForest ensemble member for hybrid stability
        rf_fungal = RandomForestClassifier(n_estimators=80, max_depth=6, random_state=42)
        rf_fungal.fit(X, targets["fungal_spot"])
        trained["rf_fungal"] = rf_fungal

        self.models = trained
        with open(self.model_path, "wb") as f:
            pickle.dump(self.models, f)

    def fetch_open_meteo_7day(self, latitude: float, longitude: float) -> Tuple[List[Dict[str, Any]], str]:
        url = (
            "https://api.open-meteo.com/v1/forecast"
            f"?latitude={latitude}&longitude={longitude}"
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,relative_humidity_2m_mean"
            "&hourly=relative_humidity_2m,precipitation"
            "&timezone=auto&forecast_days=7"
        )
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url)
                resp.raise_for_status()
                data = resp.json()

            daily = data.get("daily", {})
            hourly = data.get("hourly", {})
            dates = daily.get("time", [])
            tmax = daily.get("temperature_2m_max", [])
            tmin = daily.get("temperature_2m_min", [])
            rain = daily.get("precipitation_sum", [])
            rh_mean = daily.get("relative_humidity_2m_mean", [])

            hourly_rh = hourly.get("relative_humidity_2m", [])
            hourly_rain = hourly.get("precipitation", [])

            days: List[Dict[str, Any]] = []
            for idx, d_str in enumerate(dates[:7]):
                # 24-hour slice for leaf-wetness proxy (RH >= 85% or rain > 0.1 mm)
                start_h = idx * 24
                end_h = start_h + 24
                rh_slice = hourly_rh[start_h:end_h]
                rain_slice = hourly_rain[start_h:end_h]
                wet_hours = 0.0
                if rh_slice:
                    for h_i, h_rh in enumerate(rh_slice):
                        h_r = rain_slice[h_i] if h_i < len(rain_slice) else 0.0
                        if (h_rh is not None and h_rh >= 85.0) or (h_r is not None and h_r > 0.1):
                            wet_hours += 1.0
                else:
                    wet_hours = max(0.0, ((rh_mean[idx] or 65.0) - 65.0) * 0.35 + (rain[idx] or 0.0) * 0.4)

                days.append({
                    "date": date.fromisoformat(d_str),
                    "temp_max_c": round(float(tmax[idx] if tmax[idx] is not None else 31.0), 1),
                    "temp_min_c": round(float(tmin[idx] if tmin[idx] is not None else 21.0), 1),
                    "humidity_pct": round(float(rh_mean[idx] if idx < len(rh_mean) and rh_mean[idx] is not None else 70.0), 1),
                    "rain_mm": round(float(rain[idx] if rain[idx] is not None else 0.0), 1),
                    "leaf_wetness_hours": round(float(wet_hours), 1),
                })
            if days:
                return days, "open-meteo-live"
        except Exception:
            pass

        # Offline / fallback realistic 7-day Chilli Belt weather pattern
        today = date.today()
        pattern = [
            (32.5, 22.0, 68.0, 0.0, 4.0),
            (33.8, 22.4, 62.0, 0.0, 3.0),
            (31.2, 23.1, 84.0, 14.5, 10.0),
            (29.8, 22.8, 88.0, 18.2, 12.0),
            (31.5, 22.2, 79.0, 3.4, 7.0),
            (34.2, 23.0, 58.0, 0.0, 2.5),
            (35.0, 23.5, 55.0, 0.0, 2.0),
        ]
        days = []
        for i, (tx, tn, rh, rn, lw) in enumerate(pattern):
            days.append({
                "date": today + timedelta(days=i),
                "temp_max_c": tx,
                "temp_min_c": tn,
                "humidity_pct": rh,
                "rain_mm": rn,
                "leaf_wetness_hours": lw,
            })
        return days, "offline-cached-profile"

    def score_7_days(
        self,
        latitude: float,
        longitude: float,
        location_name: str,
        crop_age_days: int,
        whitefly_per_trap: float,
        thrips_per_trap: float,
    ) -> List[Dict[str, Any]]:
        weather_days, source = self.fetch_open_meteo_7day(latitude, longitude)
        results: List[Dict[str, Any]] = []

        for idx, wd in enumerate(weather_days):
            age_d = crop_age_days + idx
            feats = np.array([[
                wd["temp_max_c"],
                wd["temp_min_c"],
                wd["humidity_pct"],
                wd["rain_mm"],
                wd["leaf_wetness_hours"],
                float(age_d),
                float(whitefly_per_trap),
                float(thrips_per_trap),
            ]], dtype=np.float32)

            p_damp = float(self.models["damping_off"].predict_proba(feats)[0][1]) * 100.0
            p_clcv = float(self.models["clcv_vector"].predict_proba(feats)[0][1]) * 100.0
            p_fungal_xgb = float(self.models["fungal_spot"].predict_proba(feats)[0][1]) * 100.0
            p_fungal_rf = float(self.models["rf_fungal"].predict_proba(feats)[0][1]) * 100.0
            p_fungal = 0.6 * p_fungal_xgb + 0.4 * p_fungal_rf

            # Domain rule guardrails so probabilities stay transparent & responsive
            if age_d <= 25 and wd["humidity_pct"] >= 82 and wd["leaf_wetness_hours"] >= 8:
                p_damp = max(p_damp, 72.0)
            if whitefly_per_trap >= 5.0 and wd["temp_max_c"] >= 32.0 and wd["rain_mm"] < 2.0:
                p_clcv = max(p_clcv, 74.0)
            if wd["humidity_pct"] >= 84 and wd["leaf_wetness_hours"] >= 9:
                p_fungal = max(p_fungal, 70.0)

            damp_score = round(min(98.0, max(5.0, p_damp)), 1)
            clcv_score = round(min(98.0, max(5.0, p_clcv)), 1)
            fungal_score = round(min(98.0, max(5.0, p_fungal)), 1)

            damp_lvl = _risk_level(damp_score)
            clcv_lvl = _risk_level(clcv_score)
            fungal_lvl = _risk_level(fungal_score)

            adv_en, adv_te = self._build_advisory(damp_lvl, clcv_lvl, fungal_lvl, wd)

            results.append({
                "forecast_date": wd["date"],
                "location_name": location_name,
                "temp_max_c": wd["temp_max_c"],
                "temp_min_c": wd["temp_min_c"],
                "humidity_pct": wd["humidity_pct"],
                "rain_mm": wd["rain_mm"],
                "leaf_wetness_hours": wd["leaf_wetness_hours"],
                "crop_age_days": age_d,
                "whitefly_per_trap": round(whitefly_per_trap, 1),
                "thrips_per_trap": round(thrips_per_trap, 1),
                "damping_off_score": damp_score,
                "damping_off_level": damp_lvl,
                "clcv_vector_score": clcv_score,
                "clcv_vector_level": clcv_lvl,
                "fungal_spot_score": fungal_score,
                "fungal_spot_level": fungal_lvl,
                "advisory": adv_en,
                "advisory_te": adv_te,
                "weather_source": source,
            })

        return results

    @staticmethod
    def _build_advisory(damp_lvl: str, clcv_lvl: str, fungal_lvl: str, wd: Dict[str, Any]) -> Tuple[str, str]:
        en_parts: List[str] = []
        te_parts: List[str] = []
        if damp_lvl == "High":
            en_parts.append("Skip evening tray misting & prepare Onion/Garlic antifungal drench.")
            te_parts.append("సాయంత్రం ట్రేలపై నీటి పిచికారీ ఆపి ఉల్లి/వెల్లుల్లి కషాయం డ్రెంచింగ్ సిద్ధం చేయండి.")
        if clcv_lvl == "High":
            en_parts.append("High whitefly/thrips vector pressure: spray Neem Oil 3 ml/L & check sticky traps.")
            te_parts.append("తెల్లదోమ/తామర పురుగుల ప్రమాదం ఎక్కువగా ఉంది: వేప నూనె 3 మి.లీ/లీటర్ పిచికారీ చేసి జిగురు అట్టలు చూడండి.")
        if fungal_lvl == "High":
            en_parts.append("Prolonged leaf wetness: apply preventive Chulha wood ash / Copper spray before rain.")
            te_parts.append("ఆకులపై తేమ ఎక్కువగా ఉంటుంది: వర్షానికి ముందు బూడిద లేదా కాపర్ నివారణ పిచికారీ చేయండి.")
        if not en_parts:
            if damp_lvl == "Moderate" or clcv_lvl == "Moderate" or fungal_lvl == "Moderate":
                en_parts.append("Moderate risk window: inspect leaf undersides and maintain morning ventilation.")
                te_parts.append("మధ్యస్థ ప్రమాదం: ఆకుల అడుగు భాగాన్ని పరిశీలించి ఉదయం గాలి తగిలేలా చూడండి.")
            else:
                en_parts.append("Low disease pressure: follow routine misting and organic feeding schedule.")
                te_parts.append("తక్కువ తెగులు ప్రమాదం: సాధారణ నీటి పిచికారీ మరియు సేంద్రియ ఎరువుల షెడ్యూల్ కొనసాగించండి.")
        return " ".join(en_parts), " ".join(te_parts)


_forecaster_service: OutbreakForecasterService | None = None


def get_forecaster() -> OutbreakForecasterService:
    global _forecaster_service
    if _forecaster_service is None:
        _forecaster_service = OutbreakForecasterService()
    return _forecaster_service
