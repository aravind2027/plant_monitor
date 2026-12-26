# ChilliNursery AI — Green Chilli Nursery Trial, Daily Field Tasks, Homemade Fertilizers & AI Disease Prediction (PWA)

Offline-capable full-stack Progressive Web App (PWA) tailored for smallholder green chilli growers managing **104-cavity pro-trays** (e.g., 21 trays × 104 cavities = 2,184 plants) and irrigated field parcels measured in **Guntas** (`1 Acre = 40 Guntas`).

## Architecture & Tech Stack
- **Frontend (`frontend/`)**: React 18 + TypeScript + Vite + `vite-plugin-pwa` (Service Worker + offline cache) + IndexedDB (`src/lib/offlineDb.ts`) + Tailwind CSS + Lucide Icons + Recharts + Web Speech API voice notes + English / తెలుగు instant toggle.
- **Backend (`backend/`)**: Python FastAPI + SQLAlchemy (PostgreSQL via `DATABASE_URL` or zero-config SQLite fallback) + PyTorch/torchvision **MobileNetV3** (`backend/app/services/leaf_classifier.py`) with real Grad-CAM heatmap generation + **XGBoost / Random Forest** (`backend/app/services/outbreak_forecaster.py`) + Open-Meteo 7-day weather polling + APScheduler.

## Quick Local Startup
### 1. Backend (Port 8000)
```powershell
cd backend
.\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```
*(Optional PostgreSQL: set `$env:DATABASE_URL="postgresql://user:pass@localhost:5432/chilli_nursery"` before starting; defaults to SQLite `chilli_nursery.db`.)*

### 2. Frontend PWA (Port 5173)
```powershell
cd frontend
npm run dev
```

### 3. Build Production PWA & Run Tests
```powershell
cd backend
.\.venv\Scripts\pytest -v

cd ..\frontend
npm run build
```
