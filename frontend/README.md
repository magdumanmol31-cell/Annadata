# Annadata Frontend

React and TypeScript frontend for Annadata, built with Vite.

## Run locally

From this directory:

```sh
npm install
npm run dev
```

## Supabase configuration

Create a `.env.local` file with the Supabase project URL and anon key:

```sh
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Do not commit `.env.local`. Configure authentication providers and redirect URLs in Supabase before enabling them in the app. Farmer ID verification remains unavailable until a trusted verification backend is connected.

Apply the SQL files in `../supabase/migrations/` to set up farm profiles,
expenses, soil report paths, and crop-cycle outcome records. The expense tracker
stores records per farm and displays monthly and Kharif, Rabi, or Zaid season totals.

## Crop recommendations

Crop recommendations are served by the Python API in `../ml_service/`. Follow
its README to install and run the API, and set `VITE_CROP_API_URL` in
`.env.local`. Apply the new Supabase migration before saving soil report paths.
The API validates the signed-in Supabase session and fetches the selected
farmer-owned farm profile. It extracts soil values from a saved report when
available, then combines farmer-reviewed NPK/pH with historical seasonal
climate averages for the ML shortlist. District/season production history is
used as an eligibility check, not as proof of farm-level suitability.
Farmers can enter values manually if report extraction is unavailable.
Suggestions use a public training dataset and should be confirmed with a local
agricultural expert.

The dedicated results page shows only the recommended crop shortlist with
plain-language descriptions, season, water-demand category, and a separate
short-range weather-risk note. Crops are ranked by raw Random Forest class
probability after eligibility checks; these uncalibrated probabilities are not
displayed as chances of success. The API also returns weather and observed
mandi context, but neither is blended into the crop ranking.
The crop model does not currently use saved soil type, water source, farm
location, or farmer harvest outcomes as training features.

After applying `20261020150000_add_crop_trial_outcomes.sql`, farmers can record
the crop they actually plant and optionally add harvest dates and yields. These
records include snapshots of the farm profile and reviewed NPK/pH values. They
are collected for future model evaluation; the current model does not
automatically train on them.

## Checks

```sh
npm run build
npm run lint
npm test
```
