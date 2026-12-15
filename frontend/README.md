# PrepNest resident frontend

React + Vite + Tailwind CSS frontend following the PrepNest PDF design tokens and the approved mobile dashboard direction. This preview focuses on the resident experience. Administrator screens are not part of the current frontend path; backend admin routes remain unchanged.

## Run locally

Start the local API in one terminal:

```powershell
cd backend-python
py server.py
```

The API runs on `http://127.0.0.1:4000`. For local development it uses SQLite and synthetic seed records; it does not provide live weather or verified emergency guidance. See [the backend setup guide](../backend-python/README.md) for local credentials and configuration.

In another terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Vite serves the preview at `http://localhost:5180`. The default `VITE_API_BASE_URL=/api/v1` is proxied by Vite to the local API, keeping local browser requests same-origin. Set `VITE_API_BASE_URL` to an absolute API URL when pointing at a deployed backend; that API must allow the frontend origin. Restart Vite after changing the environment file.

## Resident screens

- Public guest preview with a sample three-day forecast, a clearly separated sample preparedness outlook, and a browser-only food inventory preview.
- Resident sign-in and registration, including community area selection.
- Resident home with a forecast preview, per-food stock-duration estimates, and entry points to household details and the help directory.
- Forecast page with an online check of PAGASA's national cyclone bulletin and a chosen broad regional page, alongside clearly labeled illustrative forecast/outlook values. Offline, the last saved bulletin is labeled with its save time.
- Food stock by catalog item and its native unit, with optional expiry dates, per-item duration, and Used/Bought quick actions. Signed-in stock loads from and saves to `GET`/`PUT /api/v1/food-stock`; guests keep a separate browser-only preview.
- Household safety plan with saved meeting place, evacuation destination, contact, notes, editable tasks, and a printable copy.
- Household profile and help directory backed by the local API.
- Public and signed-in Survival tips with 20 illustrated four-step guides. Five scrap-engineering guides add detailed build, physics, and safety notes for a small LED generator, solar still, fire bellows, solar cooker, and nonpotable water pump.

## API and data behavior

The API client uses the `/api/v1` contract, sends bearer tokens for protected requests, and handles JSON and multipart requests. Resident account/profile, directory, and signed-in food stock use the API. Each food item has its own estimated duration: quantity divided by household members and that item’s assumed daily use per person. Expired stock is excluded; an expiry date caps the estimate, and food expiring within seven days is called out to use first. Rice, canned food, noodles, and ready meals use clearly labeled illustrative rates; residents can adjust each rate in the advanced controls. Custom foods accept a unit and rate. These are planning estimates, not measures of nutritional adequacy. Children, older-adult, and medical details remain planning reminders. API screens include loading, retry/error, and empty states.

An online sign-in stores a renewable device session. The frontend caches the resident's household, food stock, safety plan, area list, directory, and bulletin. Offline edits to the household, food stock, and safety plan are saved on the device and queued for sync; the header shows how many edits are waiting. When online again, the app retries sync and refreshes weather. A production service worker caches the frontend and survival guide after the first online visit. Signing out requires an online sign-in next time. Clearing app storage or uninstalling deletes unsynced edits. The renewal token expires after one year; local information remains available, while syncing then requires a new online sign-in. A packaged APK needs bundled frontend assets and a configured HTTPS API; this repository does not yet include an APK wrapper.

The PAGASA bulletin check is limited to national tropical cyclone status and broad regional page status. It cannot determine municipality-level safety. Other forecast values, area labels, and preparedness examples remain sample content and are marked as such. The app does not provide an evacuation order, SMS/push delivery, or GPS routing.

## Visual and accessibility notes

- The interface uses the PDF's primary blue, navy, green, amber, red, and teal tokens, an 8px spacing rhythm, and compact card corners.
- Signed-in mobile navigation includes Home, Forecast, Food stock, Safety plan, Survival tips, and Help. Desktop layouts use a resident navigation rail. Guests can also read Survival tips from the welcome screen.
- Statuses use text as well as color. Controls have visible focus states, plain-language labels, and touch targets of at least 44px.
