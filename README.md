# PrepNest

PrepNest is a resident-focused preparedness prototype. It brings together a public forecast preview, household food stock planning, a saved safety plan, and illustrated survival skills. Official weather status is kept separate from sample forecast values and PrepNest's own estimates.

![PrepNest survival guide showing a bicycle wheel driving a DC motor](docs/images/survival-guide.png)

## How the app flows

### Explore without an account

1. Open the welcome screen.
2. Choose **Explore forecast preview** to see sample forecast and food planning screens. The PAGASA cyclone-bulletin check is labeled separately from illustrative values.
3. Choose **Read survival tips** to open the same Survival Tips section used by signed-in residents. It contains 20 guides, including five scrap-engineering builds for light, water, airflow, and solar heat.
4. Select a guide from **Jump to a skill**. Choose steps 1–4 or use **Play**, **Pause**, **Previous**, **Next**, and **Replay**. Read its materials, instructions, engineering notes, source, and cautions before trying a build.

### Save a household plan

1. Connect to the internet once to create a resident account or sign in, then choose a community area and complete the household profile.
2. Use **Home** and **Forecast** to review the current bulletin check alongside clearly marked sample forecast and preparedness information.
3. Open **Food stock** to record actual quantities and optional expiry dates. PrepNest estimates how long each food item may last using household size and an adjustable daily use rate; it does not add unlike foods into one misleading total.
4. Open **Safety plan** to record a meeting place, evacuation destination, contact, notes, and tasks. Print a copy if useful.
5. Open **Survival tips** from the resident navigation to read and play the illustrated guides. Use **Help** for the directory.

After the first online sign-in, PrepNest keeps the device session and saves the household profile, food stock, safety plan, area list, help directory, and last weather bulletin locally. You can open these screens and edit your plan without a connection. Offline edits show **waiting to sync** and are sent to the API when it is reachable again. The weather card labels its saved copy and its save time; it refreshes only while online. Survival tips are bundled with the app. Signing out removes the device session, so signing in again needs internet. Local data can be lost if the app's storage is cleared or the app is uninstalled.

The guides are educational illustrations. For example, the hand-crank motor guide powers an LED; charging a phone requires a tested 5 V regulator. The solar still is a small supplemental water source and does not make chemically contaminated water safe.

## Run locally

Requirements: Python 3 and Node.js with npm. Open two terminals at the repository root.

Start the local Python API:

```powershell
cd backend-python
py server.py
```

Start the React frontend in the second terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:5180`. The API listens on `http://127.0.0.1:4000`; Vite proxies `/api/v1` to it. The first API start creates a local SQLite database and synthetic demo data. See the [Python API guide](backend-python/README.md) for configuration and demo account details, and the [frontend guide](frontend/README.md) for screen and data behavior.

## Repository layout

- `frontend/` — React, Vite, app screens, and the animated survival guides.
- `backend-python/` — current local API, database schema, migrations, and tests.
- `backend/` — older Express API retained in the prototype.
- `docs/images/` — README screenshots.

The production app shell caches its assets for offline opening after one online visit. An APK must bundle the frontend and point `VITE_API_BASE_URL` to a reachable HTTPS API for the first sign-in and later sync; `localhost` inside a phone means the phone itself. The API may use SQLite or PostgreSQL on its host. The current repository does not contain an APK wrapper or a deployed API. The app does not provide offline account creation, notifications, area-specific evacuation orders, or verified local hazard matching. Check the source and issue time of official information before acting on it.
