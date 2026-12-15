# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The production UI uses React + Vite + Tailwind CSS. The current local API is Python with SQLite; Supabase Postgres is the proposed production data store.

## Users

The product experience is resident-focused. Residents use it on mobile phones, sometimes with weak or no connectivity. Forecasts and public guidance should be available without an account; an account is optional for saving a household plan.

## Product Purpose

PrepNest helps residents understand official weather forecasts and hazard warnings for their area, see a clearly separated local preparedness outlook, and estimate how long their available food may last for their household.

## Positioning

PrepNest connects official local forecasts with practical household preparation. Official warnings remain distinct from any PrepNest estimate.

## Operating Context

Residents choose a municipality, check current official forecasts and warnings, review hazard exposure where licensed data is available, and update a personal household plan. Emergency information is time-sensitive, so every forecast and warning needs a source, issue time, validity period, and stale-data state.

## Capabilities and Constraints

- The revised product plan is resident-only. Admin workflows are outside the proposed resident experience; existing admin code remains in the repository until separately retired.
- A public forecast view should work without sign-in. Accounts are optional for saved household plans and preferences.
- A live check of PAGASA's national tropical cyclone bulletin is available. It must show the source and checked time and must not be treated as an area-specific all-clear. Other forecast and warning content in the prototype remains sample data.
- Official agency warnings, official forecasts, static hazard exposure, and PrepNest estimates must be labeled separately.
- The resident records the actual stock amount for each food, such as kilograms of rice, cans, or packs. Each item shows its own estimated duration from household size and a visible, adjustable use rate. Foods nearing expiry appear in a use-first list. Different foods are not summed into a misleading single food-days figure.
- Offline access and notifications are future work. Cached information must retain its source and issue time and display when it may be stale.
- The current app uses React + Vite and a Python API with local SQLite. Supabase Postgres is the proposed production data store; weather ingestion and hosting are not configured.

## Brand Commitments

- Use the PrepNest name and follow the user-approved design system from the supplied PDF.
- Colors: primary #2563EB, navy #1E3A8A, success #16A34A, warning #F59E0B, danger #DC2626, teal #0D9488, and surface #F3F4F6.
- Typography: Inter with a system sans-serif fallback. The PDF specifies H1 28px bold, H2 22px semibold, body 16px, labels 14px, and 1.5 line height.
- Use an 8px spacing grid, 8px card/input corners, light borders, and subtle card shadows.
- On mobile, use a bottom tab bar with Home, Forecast, Food stock, Safety plan, and Help. Keep status meaning visible in text as well as color.

## Evidence on Hand

The supplied source document is `C:\Users\reygann\Downloads\prepnest_group6-1.pdf`. The revised planning copy is `output/pdf/PrepNest_Resident_Forecast_Plan.pdf`. The workspace contains the existing React frontend and Python API. Live PAGASA national and broad regional bulletin checks are available; full local warning matching, production hosting, and a production database are not configured here.

## Product Principles

- Put official warnings and their source above PrepNest interpretations.
- Make the resident's next preparedness action easy to find.
- Never show an all-clear state when source data are missing, expired, or unavailable.
- Label forecast, exposure, and estimate data with their source, issue time, validity, and uncertainty.
- Keep the resident's food inventory under their control; do not imply that PrepNest provides food or prescribes dietary quantities.
- Use plain language and visible text labels for status and severity.
- Keep layouts usable across mobile, tablet, and desktop widths, including weak-connectivity states.
- Treat sample values as illustrative, never as operational guidance.

## Accessibility & Inclusion

Follow the PDF's requirements: at least 4.5:1 text contrast, meaningful image alt text, keyboard-operable controls, semantic HTML, visible focus states, minimum 44px button targets, and plain language for stressful situations.
