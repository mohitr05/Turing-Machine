# Production Deployment, Architecture & Recovery Guide

## 1. Local Architecture Overview

| Directory / File | Responsibility |
| :--- | :--- |
| `backend/app/config.py` | Centralized environment-aware configuration (`TM_HOST`, `TM_PORT`, `TM_CORS_ORIGINS`, `TM_MODELS_DIR`, `TM_LOG_LEVEL`). Defaults strictly to `127.0.0.1:8000`. |
| `backend/app/schemas.py` | Strict Pydantic v2 7-tuple machine, simulation, prediction, and `MachineExportEnvelope` (`schema_version=1`) contracts. |
| `backend/app/simulator.py` | Pure-Python deterministic single-tape simulator (`dict[int, str]` sparse tape). |
| `backend/app/features.py` | Authoritative 14-feature extractor shared between training and inference. |
| `backend/app/predictor.py` | Bounded halting predictor with path-traversal-safe artifact loading from `models/pilot_v2/`. |
| `backend/app/main.py` | FastAPI ASGI service with 256 KiB request size guard, localhost CORS policy, security response headers, `/api/*` routes, and static SPA mount. |
| `backend/experiments/` | Offline dataset generation, audit, grouped zero-leakage splitting, and model training scripts. |
| `backend/tests/` | Automated pytest suite (`test_simulator.py`, `test_api.py`, `test_predictor.py`, `test_ml_fixtures.py`, `test_dataset.py`, `test_audit_and_pilot.py`). |
| `frontend/src/utils/machineJson.ts` | Strict client-side JSON envelope export, layout reconciliation, prototype-pollution protection, and duplicate/overwrite-safe import validation. |
| `frontend/dist/` | Built production SPA assets served directly by FastAPI on `http://127.0.0.1:8000/`. |
| `models/pilot_v2/` | Production-selected Random Forest pipelines (`halt_by_50.joblib`, `halt_by_200.joblib`, `halt_by_1000.joblib`) and `manifest.json`. |
| `start_server.bat` / `run.ps1` | Windows single-instance startup scripts with venv, dependency, build, and port-occupation checks. |

## 2. Production Build & Startup

1. **Ensure Python `.venv` dependencies are installed**:
   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt -r backend\requirements-ml.txt
   ```
2. **Build frontend static bundle** (output in `frontend/dist/`):
   ```powershell
   cd frontend
   npm ci
   npm run build
   cd ..
   ```
3. **Verify all tests pass**:
   ```powershell
   .\.venv\Scripts\python.exe -m pytest -v
   cd frontend && npm test -- --run && npx tsc --noEmit && cd ..
   ```
4. **Launch locally**:
   - Double-click `start_server.bat` (or run `.\start_server.bat` from a terminal).
   - Opens `http://127.0.0.1:8000` automatically once `/api/health` responds `{"status":"ok"}`.
   - Press `Ctrl+C` in the server console window to shut down gracefully.

## 3. Environment Variables (`.env.example`)

- `TM_HOST` (default `127.0.0.1`): Keep bound to loopback for local-only security.
- `TM_PORT` / `PORT` (default `8000`): TCP port (`TM_PORT` takes precedence over platform-injected `PORT`).
- `TM_CORS_ORIGINS`: Comma-separated list of permitted browser origins (defaults to localhost/127.0.0.1 ports 8000 and 5173).
- `TM_MODELS_DIR`: Override path to model bundle directory (defaults to `models/pilot_v2`).
- `TM_LOG_LEVEL`: Logging level (`INFO`, `WARNING`, `ERROR`).
- `TM_NO_BROWSER=1`: Optional flag for headless/automated runs of `start_server.bat`.

## 4. Container & PaaS Deployment

- **Python PaaS (Render / Railway / Heroku / Fly.io)**:
  - Install dependencies from root `requirements.txt` (`pip install -r requirements.txt`), which includes FastAPI/Uvicorn and pinned production ML runtime dependencies (`scikit-learn==1.7.1`, `pandas==3.0.4`, `joblib==1.5.1`, `numpy==2.5.4`).
  - Start command (`Procfile`): `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}`.
  - Pre-built static assets in `frontend/dist/` are served directly by FastAPI on `/`.
  - If hosting the frontend on a separate origin, set `TM_CORS_ORIGINS` to that origin.
- **Docker**:
  ```bash
  docker build -t turing-machine-app .
  docker run -p 8000:8000 turing-machine-app
  ```

## 5. Recovery Procedure

- If ML artifacts under `models/pilot_v2/` are missing or corrupted, regenerate/retrain deterministically from the repository root:
  ```powershell
  .\.venv\Scripts\python.exe -m backend.experiments.train_pilot_v2
  ```
- Exact simulation (`/api/simulate`) remains operational even if ML artifacts are unavailable.
