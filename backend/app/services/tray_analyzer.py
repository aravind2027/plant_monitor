import base64
import io
from typing import Any, Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw


def _rgb_to_hsv_arrays(arr: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Convert float32 RGB [0,1] HxWx3 array to Hue [0,360), Sat [0,1], Val [0,1]."""
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    diff = max_c - min_c + 1e-6

    hue = np.zeros_like(r)
    mr = max_c == r
    mg = max_c == g
    mb = max_c == b
    hue[mr] = (60.0 * ((g[mr] - b[mr]) / diff[mr])) % 360.0
    hue[mg] = 60.0 * ((b[mg] - r[mg]) / diff[mg]) + 120.0
    hue[mb] = 60.0 * ((r[mb] - g[mb]) / diff[mb]) + 240.0
    sat = diff / (max_c + 1e-6)
    val = max_c
    return hue, sat, val


def is_likely_tray_overview(image_bytes: bytes, hint_filename: str = "") -> bool:
    """
    Lightweight heuristic to auto-detect wide nursery tray overview photos vs single close-up leaf photos.
    Checks for dark cocopeat/tray grid cells mixed with distributed green seedling patches or yellow sticky traps.
    """
    fname = (hint_filename or "").lower()
    if any(k in fname for k in ("tray", "nursery", "overview", "protray", "pro-tray", "shed", "rack")):
        return True
    if any(k in fname for k in ("sample_healthy", "clcv", "damping", "cercospora", "thrip", "nutrient")):
        return False

    img = Image.open(io.BytesIO(image_bytes)).convert("RGB").resize((260, 160))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    hue, sat, val = _rgb_to_hsv_arrays(arr)

    green_mask = (hue >= 68) & (hue <= 165) & (sat > 0.18) & (val > 0.18)
    dark_cocopeat = (val < 0.28) & (sat < 0.55)
    yellow_trap = (hue >= 42) & (hue <= 66) & (sat > 0.45) & (val > 0.50)

    # Check spatial fragmentation across a 13x8 grid
    rows, cols = 8, 13
    cell_h, cell_w = 160 // rows, 260 // cols
    mixed_cells = 0
    for r_i in range(rows):
        for c_i in range(cols):
            g_cell = green_mask[r_i * cell_h:(r_i + 1) * cell_h, c_i * cell_w:(c_i + 1) * cell_w].mean()
            if 0.08 < g_cell < 0.85:
                mixed_cells += 1

    has_trap = float(yellow_trap.mean()) > 0.004
    has_tray_mix = float(dark_cocopeat.mean()) > 0.16 and float(green_mask.mean()) > 0.08 and mixed_cells >= 18
    return has_trap or has_tray_mix


def analyze_nursery_tray(image_bytes: bytes, hint_filename: str = "") -> Dict[str, Any]:
    """
    Whole Nursery Tray Overview Analyzer using Pillow + NumPy color & 13x8 (104-cavity) grid segmentation.
    Estimates germination/filled-cell coverage %, empty cell gaps, surface moisture/algae risk,
    and yellow sticky trap visibility, and renders an annotated grid overlay image.
    """
    orig = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    w_proc, h_proc = 390, 240  # Divisible by 13 cols x 8 rows = 104 cavities
    img_proc = orig.resize((w_proc, h_proc))
    arr = np.asarray(img_proc, dtype=np.float32) / 255.0
    hue, sat, val = _rgb_to_hsv_arrays(arr)

    # Masks
    green_seedling = (hue >= 68) & (hue <= 165) & (sat > 0.18) & (val > 0.18)
    yellow_trap = (hue >= 40) & (hue <= 67) & (sat > 0.42) & (val > 0.48)
    dark_wet_cocopeat = (val < 0.22) & (sat < 0.50) & (~green_seedling)
    algae_green_slime = (hue >= 135) & (hue <= 185) & (sat > 0.25) & (val < 0.36)
    bare_dry_cocopeat = (val >= 0.18) & (val < 0.55) & (hue >= 12) & (hue <= 45) & (~green_seedling)

    # 13x8 = 104 cavity grid analysis
    rows, cols = 8, 13
    cell_h, cell_w = h_proc // rows, w_proc // cols
    filled_cells = 0
    empty_cells = 0
    wet_cells = 0

    overlay = img_proc.convert("RGBA")
    draw = ImageDraw.Draw(overlay, "RGBA")

    for r_i in range(rows):
        for c_i in range(cols):
            y0, y1 = r_i * cell_h, (r_i + 1) * cell_h
            x0, x1 = c_i * cell_w, (c_i + 1) * cell_w
            g_ratio = float(green_seedling[y0:y1, x0:x1].mean())
            w_ratio = float((dark_wet_cocopeat[y0:y1, x0:x1] | algae_green_slime[y0:y1, x0:x1]).mean())
            t_ratio = float(yellow_trap[y0:y1, x0:x1].mean())

            if t_ratio > 0.18:
                draw.rectangle([x0 + 1, y0 + 1, x1 - 2, y1 - 2], outline=(250, 204, 21, 230), fill=(250, 204, 21, 55), width=2)
            elif g_ratio >= 0.22:
                filled_cells += 1
                draw.rectangle([x0 + 1, y0 + 1, x1 - 2, y1 - 2], outline=(34, 197, 94, 165), width=1)
            else:
                empty_cells += 1
                if w_ratio >= 0.48:
                    wet_cells += 1
                    draw.rectangle([x0 + 1, y0 + 1, x1 - 2, y1 - 2], outline=(59, 130, 246, 220), fill=(59, 130, 246, 55), width=2)
                else:
                    draw.rectangle([x0 + 1, y0 + 1, x1 - 2, y1 - 2], outline=(239, 68, 68, 210), fill=(239, 68, 68, 45), width=2)

    total_assessed = max(1, filled_cells + empty_cells)
    coverage_pct = round((filled_cells / total_assessed) * 100.0, 1)
    empty_pct = round((empty_cells / total_assessed) * 100.0, 1)
    wet_surface_pct = round(float((dark_wet_cocopeat | algae_green_slime).mean()) * 100.0, 1)
    yellow_trap_pct = round(float(yellow_trap.mean()) * 100.0, 2)
    yellow_trap_detected = yellow_trap_pct >= 0.35

    if wet_surface_pct >= 32.0 or float(algae_green_slime.mean()) > 0.06:
        moisture_status = "High Wetness / Algae Risk"
        moisture_status_te = "అధిక తేమ / నాచు (ఆల్గే) ప్రమాదం"
    elif wet_surface_pct >= 18.0:
        moisture_status = "Moderate Moisture"
        moisture_status_te = "మధ్యస్థ తేమ"
    else:
        moisture_status = "Optimal / Well-Drained"
        moisture_status_te = "సరైన తేమ / మంచి డ్రైనేజీ"

    # Determine overall tray health classification & severity
    if wet_surface_pct >= 32.0 or coverage_pct < 65.0:
        severity = "High"
        predicted_class = "Nursery Tray Alert: Gaps & Moisture Risk"
        predicted_class_te = "నర్సరీ ట్రే హెచ్చరిక: ఖాళీ గుంటలు & తేమ ప్రమాదం"
    elif coverage_pct < 82.0 or not yellow_trap_detected or wet_surface_pct >= 20.0:
        severity = "Moderate"
        predicted_class = "Nursery Tray Overview: Minor Gaps / Monitoring Needed"
        predicted_class_te = "నర్సరీ ట్రే పరిశీలన: కొన్ని ఖాళీ గుంటలు / పర్యవేక్షణ అవసరం"
    else:
        severity = "Low"
        predicted_class = "Healthy Uniform 104-Cavity Nursery Canopy"
        predicted_class_te = "ఆరోగ్యకరమైన మరియు సమానమైన 104-గుంటల నారు"

    meaning = (
        f"Estimated {coverage_pct}% filled seedling canopy across {total_assessed} tray cells "
        f"({empty_cells} bare/empty cell gaps). Surface wetness/algae ratio is {wet_surface_pct}% ({moisture_status}). "
        + (
            "Yellow sticky traps are visible in the nursery."
            if yellow_trap_detected
            else "No yellow sticky traps detected in frame."
        )
    )
    meaning_te = (
        f"మొత్తం {total_assessed} గుంటలలో {coverage_pct}% నారు మొలకెత్తింది ({empty_cells} ఖాళీ గుంటలు ఉన్నాయి). "
        f"ఉపరితల తేమ/నాచు శాతం {wet_surface_pct}% ({moisture_status_te}). "
        + (
            "నర్సరీలో పసుపు జిగురు అట్టలు కనిపించాయి."
            if yellow_trap_detected
            else "ఫోటోలో పసుపు జిగురు అట్టలు కనిపించలేదు."
        )
    )

    organic_steps: List[str] = []
    organic_steps_te: List[str] = []

    if empty_cells >= 10:
        organic_steps.append(
            f"Gap-fill or re-sow ~{empty_cells} empty cocopeat cavities with pre-soaked treated chilli seeds (or consolidate healthy seedlings)."
        )
        organic_steps_te.append(
            f"ఖాళీగా ఉన్న ~{empty_cells} కోకోపీట్ గుంటలలో నానబెట్టిన విత్తనాలతో గ్యాప్-ఫిల్లింగ్ చేయండి లేదా ఆరోగ్యకరమైన నారును సర్దుబాటు చేయండి."
        )
    if wet_surface_pct >= 24.0:
        organic_steps.append(
            "Reduce misting frequency (skip evening mist) and improve shade-net airflow to prevent Pythium damping-off & algae crust."
        )
        organic_steps_te.append(
            "సాయంత్రం నీటి పిచికారీ ఆపి గాలి వెలుతురు పెంచండి; లేదంటే నారుకుళ్ళు (Damping-Off) మరియు నాచు పెరుగుతుంది."
        )
        organic_steps.append(
            "Drench wet cells with Onion/Garlic skin antifungal decoction (1:5) or Trichoderma viride @ 5 g/L."
        )
        organic_steps_te.append(
            "తడి ఎక్కువగా ఉన్న గుంటలలో ఉల్లి/వెల్లుల్లి తొక్కల కషాయం (1:5) లేదా ట్రైకోడెర్మా విరిడి @ 5 గ్రా/లీటర్ డ్రెంచింగ్ చేయండి."
        )
    if yellow_trap_detected:
        organic_steps.append(
            "Yellow sticky traps detected: inspect and count trapped whiteflies & thrips today and log in the Outbreak tab."
        )
        organic_steps_te.append(
            "పసుపు జిగురు అట్టలు గుర్తించబడ్డాయి: వాటిపై అంటుకున్న తెల్లదోమ & తామర పురుగులను ఈరోజే లెక్కించి నమోదు చేయండి."
        )
    else:
        organic_steps.append(
            "Hang yellow sticky traps 6–8 inches above the seedling canopy (4 traps per 20-tray bench) to catch CLCV whitefly vectors early."
        )
        organic_steps_te.append(
            "ఆకు ముడత తెల్లదోమలను ముందే పట్టుకోవడానికి నారు కంటే 6–8 అంగుళాల ఎత్తులో పసుపు జిగురు అట్టలు కట్టండి."
        )

    if not organic_steps:
        organic_steps.append("Canopy coverage is strong. Continue morning misting and weekly Neem Oil 1500 ppm (2 ml/L) spray.")
        organic_steps_te.append("నారు పెరుగుదల బాగుంది. ఉదయం తేలికపాటి నీటి తుంపర మరియు వారానికోసారి వేప నూనె (2 మి.లీ/లీటర్) కొనసాగించండి.")

    chemical_steps = [
        "Only if collar rot / damping-off lesions appear in overly wet cells: spot-drench Metalaxyl-M 4% + Mancozeb 64% WP @ 2.0 g/L.",
        "If sticky-trap whiteflies exceed 5/trap: spray Thiamethoxam 25% WG @ 0.25 g/L.",
    ]
    chemical_steps_te = [
        "తడి ఎక్కువగా ఉన్న గుంటలలో నారుకుళ్ళు కనిపిస్తే మాత్రమే: మెటాలాక్సిల్-M 4% + మాంకోజెబ్ 64% WP @ 2.0 గ్రా/లీటర్ డ్రెంచింగ్ చేయండి.",
        "అట్టకు 5 కంటే ఎక్కువ తెల్లదోమలు ఉంటే: థయోమెథాక్సామ్ 25% WG @ 0.25 గ్రా/లీటర్ పిచికారీ చేయండి.",
    ]

    # Render images
    buf_ov = io.BytesIO()
    overlay.convert("RGB").save(buf_ov, format="PNG")
    overlay_b64 = "data:image/png;base64," + base64.b64encode(buf_ov.getvalue()).decode("ascii")

    buf_thumb = io.BytesIO()
    orig.resize((390, 240)).save(buf_thumb, format="JPEG", quality=85)
    thumb_b64 = "data:image/jpeg;base64," + base64.b64encode(buf_thumb.getvalue()).decode("ascii")

    confidence = round(min(96.0, 74.0 + 0.18 * coverage_pct + (6.0 if yellow_trap_detected else 0.0)), 1)

    return {
        "scan_mode": "tray",
        "predicted_class": predicted_class,
        "predicted_class_te": predicted_class_te,
        "meaning": meaning,
        "meaning_te": meaning_te,
        "confidence": confidence,
        "severity": severity,
        "class_probabilities": {
            "Green Canopy Coverage": coverage_pct,
            "Empty / Bare Cocopeat Gaps": empty_pct,
            "Wet / Algae Surface Risk": wet_surface_pct,
        },
        "tray_metrics": {
            "germination_coverage_pct": coverage_pct,
            "filled_cells_est": filled_cells,
            "total_cells_grid": total_assessed,
            "empty_cell_gaps_count": empty_cells,
            "empty_cell_gaps_pct": empty_pct,
            "wet_surface_risk_pct": wet_surface_pct,
            "moisture_status": moisture_status,
            "moisture_status_te": moisture_status_te,
            "yellow_trap_detected": yellow_trap_detected,
            "yellow_trap_pct": yellow_trap_pct,
        },
        "organic_treatment": organic_steps,
        "organic_treatment_te": organic_steps_te,
        "chemical_treatment": chemical_steps,
        "chemical_treatment_te": chemical_steps_te,
        "gradcam_overlay_b64": overlay_b64,
        "original_thumb_b64": thumb_b64,
    }
