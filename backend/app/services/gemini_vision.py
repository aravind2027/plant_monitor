import base64
import copy
import io
import json
import re
from typing import Any, Dict, List, Optional

import httpx
from PIL import Image

from ..config import get_gemini_api_key, get_gemini_fallback_model, get_gemini_model
from .tray_analyzer import analyze_nursery_tray


GEMINI_ENDPOINT_TMPL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

GEMINI_SYSTEM_INSTRUCTION = (
    "Concise agronomy vision API. Return ONLY valid minified JSON with exact keys "
    "p (identified plant name), v ('field' or 'tray'), d (disease/pest/issue or 'Healthy'), "
    "c (brief cause <=15 words), org (organic treatment name), prep (array of <=3 short steps), "
    "chem (active chemical + brand example), dose (exact rate per L water & method), "
    "risk (array of nearby susceptible crops). "
    "1. Inspect the image or question and AUTO-IDENTIFY the plant species (support all field crops, "
    "vegetables, leafy greens, gourds, chilli, tomato, brinjal, marigold, paddy, maize, beans). "
    "2. Detect view type: 'field' or 'tray' (nursery pro-tray/seedling bed). Only perform tray germination/moisture checks if v='tray'. "
    "3. Keep every value short and telegraphic. "
    "If healthy, set c='none', org='none', prep=[], chem='none', dose='none', risk=[]. "
    "Language: English (or Telugu if lang=te)."
)


def _clean_base64_data(raw_b64: str) -> str:
    txt = (raw_b64 or "").strip()
    if txt.startswith("data:") and "," in txt:
        txt = txt.split(",", 1)[1].strip()
    return txt


def _log_outgoing_gemini_request(model: str, payload: Dict[str, Any]) -> None:
    part_summaries: List[Dict[str, Any]] = []
    for content in payload.get("contents") or []:
        for part in content.get("parts") or []:
            if "inlineData" in part:
                inline = part["inlineData"] or {}
                part_summaries.append({
                    "type": "inlineData",
                    "mimeType": inline.get("mimeType"),
                    "data_len": len(inline.get("data") or ""),
                })
            elif "text" in part:
                part_summaries.append({
                    "type": "text",
                    "len": len(part.get("text") or ""),
                })
    print(
        f"[Gemini Request] model={model} payload_keys={list(payload.keys())} "
        f"generationConfig={payload.get('generationConfig')} parts={part_summaries}"
    )


def _strip_json_fences(raw_text: str) -> str:
    txt = (raw_text or "").strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```(?:json)?\s*", "", txt, flags=re.IGNORECASE)
        txt = re.sub(r"\s*```$", "", txt)
    return txt.strip()


def _parse_gemini_json(raw_text: str) -> Dict[str, Any]:
    cleaned = _strip_json_fences(raw_text)
    if not cleaned:
        raise RuntimeError("Gemini API returned empty text instead of JSON")
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if not match:
            raise RuntimeError(f"Gemini returned invalid JSON: {cleaned[:200]}")
        parsed = json.loads(match.group(0))
    if not isinstance(parsed, dict):
        raise RuntimeError("Gemini JSON output was not an object")
    return parsed


def _as_list(val: Any) -> List[str]:
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str) and val.strip() and val.strip().lower() != "none":
        return [s.strip() for s in re.split(r"\n|•|\d+\.\s+", val) if s.strip()]
    return []


def _build_tiny_user_prompt(das_stage: str, scan_mode: str, lang: str) -> str:
    das_match = re.search(r"-?\d+", das_stage or "")
    das_val = das_match.group(0) if das_match else "21"
    lang_code = "te" if (lang or "").lower().startswith("te") else "en"
    base = f"das={das_val};lang={lang_code}"
    if scan_mode == "tray":
        base += ";view=tray"
    elif scan_mode == "leaf":
        base += ";view=field"
    return base


def _is_healthy_label(d_val: str) -> bool:
    low = (d_val or "").strip().lower()
    return low in ("healthy", "healthy leaf", "healthy plant", "healthy tray", "ఆరోగ్య", "ఆరోగ్యకరమైన ఆకు", "ఆరోగ్యకరమైన")


def _infer_severity_and_health(d_val: str, is_tray: bool) -> tuple[str, str]:
    if _is_healthy_label(d_val):
        return "None", "Healthy"
    low = (d_val or "").lower()
    critical_terms = (
        "virus", "clcv", "curl", "damping", "collar rot", "wilt", "blast",
        "stalk rot", "armyworm", "faw", "bph", "borer", "blight",
        "వైరస్", "నారుకుళ్ళు", "వడలు", "అగ్గి", "కత్తెర", "కుళ్ళు",
    )
    if any(k in low for k in critical_terms):
        return "Critical", "Critical"
    if is_tray and ("gap" in low or "wet" in low or "overwater" in low or "algae" in low):
        return "High", "Attention Needed"
    return "High", "Attention Needed"


async def _call_gemini_structured(parts: List[Dict[str, Any]], api_key: str) -> Dict[str, Any]:
    sanitized_parts: List[Dict[str, Any]] = []
    for p in parts:
        if "inlineData" in p and isinstance(p["inlineData"], dict):
            cleaned_b64 = _clean_base64_data(str(p["inlineData"].get("data") or ""))
            if cleaned_b64:
                sanitized_parts.append({
                    "inlineData": {
                        "mimeType": str(p["inlineData"].get("mimeType") or "image/jpeg"),
                        "data": cleaned_b64,
                    }
                })
        elif "text" in p:
            sanitized_parts.append({"text": str(p["text"])})

    payload: Dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": GEMINI_SYSTEM_INSTRUCTION}]},
        "contents": [{"parts": sanitized_parts}],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": 768,
            "responseMimeType": "application/json",
        },
    }

    models_to_try = [m for m in dict.fromkeys([get_gemini_model(), get_gemini_fallback_model()]) if m]
    resp_json: Optional[Dict[str, Any]] = None
    last_err: Optional[str] = None

    async with httpx.AsyncClient(timeout=30.0) as client:
        for mdl in models_to_try:
            url = GEMINI_ENDPOINT_TMPL.format(model=mdl)
            _log_outgoing_gemini_request(mdl, payload)
            res = await client.post(url, params={"key": api_key}, json=payload)
            if res.status_code == 400 and "responseMimeType" in (res.text or ""):
                fallback_payload = copy.deepcopy(payload)
                fallback_payload["generationConfig"].pop("responseMimeType", None)
                _log_outgoing_gemini_request(mdl, fallback_payload)
                res = await client.post(url, params={"key": api_key}, json=fallback_payload)
            if res.status_code == 404:
                last_err = f"Model {mdl} returned 404"
                continue
            if res.status_code >= 400:
                raise RuntimeError(f"Gemini API HTTP {res.status_code}: {res.text[:250]}")
            resp_json = res.json()
            break

    if resp_json is None:
        raise RuntimeError(last_err or "Gemini API request failed")

    candidates = resp_json.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini API returned empty candidates")

    out_parts = ((candidates[0].get("content") or {}).get("parts")) or []
    raw_text = "".join(str(p.get("text", "")) for p in out_parts).strip()
    return _parse_gemini_json(raw_text)


def _map_parsed_to_scan_dict(
    parsed: Dict[str, Any],
    crop_name: str,
    scan_mode: str,
    lang: str,
    thumb_b64: str,
    image_bytes: Optional[bytes] = None,
    filename: str = "",
) -> Dict[str, Any]:
    detected_plant = str(parsed.get("p") or crop_name or "Detected Crop").strip()
    v_view = str(parsed.get("v") or "").strip().lower()
    d_issue = str(parsed.get("d") or "Healthy").strip()
    c_cause = str(parsed.get("c") or "none").strip()
    org_name = str(parsed.get("org") or "none").strip()
    prep_steps = _as_list(parsed.get("prep"))
    chem_name = str(parsed.get("chem") or "none").strip()
    dose_rate = str(parsed.get("dose") or "none").strip()
    risk_crops = _as_list(parsed.get("risk"))

    healthy = _is_healthy_label(d_issue)
    if v_view in ("field", "tray"):
        is_tray = v_view == "tray"
    else:
        is_tray = scan_mode == "tray"

    ui_scan_mode = "tray" if is_tray else "leaf"
    scan_type = "whole_tray_or_bed" if is_tray else "single_leaf"

    severity, health_status = _infer_severity_and_health(d_issue, is_tray)
    conf = 93.0 if not healthy else 95.0

    if healthy:
        meaning_txt = "No disease, pest, or stress lesions detected."
        organic_list = ["Healthy crop — continue routine morning watering and trap monitoring."]
        chemical_list = ["No chemical treatment needed."]
        next_task_txt = f"{detected_plant}: Routine healthy check"
    else:
        meaning_txt = c_cause if c_cause.lower() != "none" else d_issue
        organic_list = [
            f"{org_name}: {step}" if i == 0 and org_name.lower() != "none" else step
            for i, step in enumerate(prep_steps)
        ]
        if not organic_list and org_name.lower() != "none":
            organic_list = [org_name]
        if not organic_list:
            organic_list = ["Apply Neem Oil 1500 ppm (3 ml/L) and monitor."]

        if chem_name.lower() != "none" and dose_rate.lower() != "none":
            chemical_list = [f"{chem_name} — {dose_rate}"]
        elif chem_name.lower() != "none":
            chemical_list = [chem_name]
        else:
            chemical_list = ["No chemical rescue needed unless symptoms spread."]

        first_step = prep_steps[0] if prep_steps else (org_name if org_name.lower() != "none" else d_issue)
        next_task_txt = f"{detected_plant} ({d_issue}): {first_step}"[:140]

    overlay_b64 = thumb_b64
    tray_metrics: Optional[Dict[str, Any]] = None
    if is_tray and image_bytes:
        seg = analyze_nursery_tray(image_bytes, hint_filename=filename)
        overlay_b64 = seg.get("gradcam_overlay_b64", thumb_b64)
        tray_metrics = seg.get("tray_metrics")

    return {
        "detected_plant": detected_plant,
        "scan_mode": ui_scan_mode,
        "scan_type": scan_type,
        "health_status": health_status,
        "predicted_class": d_issue,
        "predicted_class_te": d_issue if lang == "te" else "",
        "meaning": meaning_txt,
        "meaning_te": meaning_txt if lang == "te" else "",
        "confidence": conf,
        "severity": severity,
        "class_probabilities": {d_issue: conf},
        "tray_metrics": tray_metrics,
        "organic_treatment": organic_list,
        "organic_treatment_te": organic_list if lang == "te" else [],
        "chemical_treatment": chemical_list,
        "chemical_treatment_te": chemical_list if lang == "te" else [],
        "nearby_risk_crops": risk_crops,
        "dose_rate": "" if dose_rate.lower() == "none" else dose_rate,
        "next_task": next_task_txt,
        "next_task_te": next_task_txt if lang == "te" else "",
        "ai_provider": "gemini-vision",
        "gradcam_overlay_b64": overlay_b64,
        "original_thumb_b64": thumb_b64,
    }


async def diagnose_with_gemini(
    image_bytes: bytes,
    filename: str,
    crop_name: str,
    crop_slug: str,
    das_stage: str = "",
    scan_mode: str = "auto",
    lang: str = "en",
    api_key_override: Optional[str] = None,
) -> Dict[str, Any]:
    api_key = get_gemini_api_key(api_key_override)
    if not api_key:
        raise ValueError("GEMINI_API_KEY is missing in .env")

    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    resized = img.copy()
    resized.thumbnail((768, 768), Image.Resampling.LANCZOS)
    buf_send = io.BytesIO()
    resized.save(buf_send, format="JPEG", quality=82, optimize=True)
    b64_img = _clean_base64_data(base64.b64encode(buf_send.getvalue()).decode("ascii"))

    buf_thumb = io.BytesIO()
    thumb = img.copy()
    thumb.thumbnail((390, 390), Image.Resampling.LANCZOS)
    thumb.save(buf_thumb, format="JPEG", quality=82)
    thumb_b64 = "data:image/jpeg;base64," + base64.b64encode(buf_thumb.getvalue()).decode("ascii")

    tiny_prompt = _build_tiny_user_prompt(das_stage, scan_mode, lang)
    parts = [
        {"text": tiny_prompt},
        {"inlineData": {"mimeType": "image/jpeg", "data": b64_img}},
    ]
    parsed = await _call_gemini_structured(parts, api_key)
    return _map_parsed_to_scan_dict(
        parsed=parsed,
        crop_name=crop_name,
        scan_mode=scan_mode,
        lang=lang,
        thumb_b64=thumb_b64,
        image_bytes=image_bytes,
        filename=filename,
    )


async def ask_plant_with_gemini(
    question: str,
    crop_name: str = "Auto-Identified Crop",
    das_stage: str = "",
    lang: str = "en",
    weather_summary: str = "",
    api_key_override: Optional[str] = None,
) -> Dict[str, Any]:
    api_key = get_gemini_api_key(api_key_override)
    if not api_key:
        raise ValueError("GEMINI_API_KEY is missing in .env")

    lang_code = "te" if (lang or "").lower().startswith("te") else "en"
    ctx_parts = [f"lang={lang_code}"]
    if das_stage:
        ctx_parts.append(f"stage={das_stage}")
    if weather_summary:
        ctx_parts.append(f"weather={weather_summary}")
    prompt_text = f"{';'.join(ctx_parts)} | Q: {question.strip()}"

    parsed = await _call_gemini_structured([{"text": prompt_text}], api_key)
    return _map_parsed_to_scan_dict(
        parsed=parsed,
        crop_name=crop_name,
        scan_mode="auto",
        lang=lang,
        thumb_b64="",
        image_bytes=None,
        filename="",
    )
