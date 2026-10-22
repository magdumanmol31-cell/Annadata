# Crop recommendation API

This is a Python FastAPI service used by the Annadata frontend. It reads the
selected farm's saved profile from Supabase, uses reviewed soil-report values
with a Random Forest classifier trained on the public Kaggle dataset, and
displays district/season crop history separately as local context. The dataset
sources, license checks, and limitations are documented in
[`data/README.md`](./data/README.md).

## Local setup (Windows PowerShell)

```powershell
cd ml_service
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt

$env:SUPABASE_URL = "https://your-project.supabase.co"
$env:SUPABASE_ANON_KEY = "your-supabase-anon-key"
$env:CROP_ALLOWED_ORIGINS = "http://localhost:5173"
# Optional: required to enable mandi price context
$env:DATA_GOV_IN_API_KEY = "your-data-gov-in-api-key"
uvicorn app.main:app --reload --port 8000
```

Set `VITE_CROP_API_URL=http://localhost:8000` in `frontend/.env.local`, alongside
the existing Supabase URL and anon key. Restart Vite after changing the file.
The API checks each request's Supabase access token before accepting a soil
report or recommendation request. The recommendation endpoint fetches the farm
profile using that same token and only reads a farm belonging to the signed-in
user. Configure `CROP_ALLOWED_ORIGINS` to the
deployed frontend origin when hosting the API; use HTTPS in production.

## Soil report reading

Text-based PDFs are read locally by the API, including common soil-test tables
with parameter headings and a following values row. Scanned PDFs and images use
Tesseract OCR. Install the Tesseract OCR executable on the API host and ensure
it is available on `PATH`; on Windows the API also checks the standard
`C:\Program Files\Tesseract-OCR\tesseract.exe` location. Set `TESSERACT_CMD`
to the executable path if it is installed elsewhere. OCR is not an external
cloud service. If Tesseract is missing, the API now returns a specific message
that scanned reports require it. The report is processed in memory and is not saved by this service.
Extraction can be wrong, so farmers must review and correct each value. Missing
or unreadable values can be entered manually.

The existing optional report upload stays optional. A farm's report path is
stored after applying the new Supabase migration. Reports uploaded before that
migration are not linked to a farm record; upload them again or use the local
file selector in the recommendation form.

## Model evaluation and tests

```powershell
python train.py
python -m pytest
```

`train.py` evaluates on a stratified 80/20 holdout grouped by exact feature
vector (identical vectors cannot cross the split) and reports accuracy, macro
precision, macro recall, and macro F1. The CSV currently has 2,200 distinct
feature vectors, so the group split also verifies that no identical sample
leaks into both sets. The current saved report contains 0.995 accuracy,
macro precision, macro recall, and macro F1 on 440 held-out rows. Metrics
describe this small public dataset only and should not be treated as
field-performance estimates. The script then fits the Random Forest on the
full dataset and saves `app/artifacts/crop_suitability.joblib` plus
`app/artifacts/evaluation_report.json`. The API uses that artifact when present;
otherwise it trains the same model from the packaged CSV. Recommendations are
not produced if climate inputs fall outside the dataset's observed feature
ranges. Model probabilities are the Random Forest's direct `predict_proba`
outputs, remain unchanged after rule-based filtering, and are labeled
uncalibrated estimates, not guarantees.
For a production API install `requirements.txt`; use `requirements-dev.txt` for
local testing.

Climate inputs are 10-year historical averages for the selected season,
retrieved from Open-Meteo's archive API. Rainfall is shown as average millimeters
per month during the season, but the dataset publisher does not define whether
its rainfall field is monthly or season-long. Season is used to select climate
averages; the model is not trained on district- or season-specific crop labels.
Location lookup and historical weather require internet access.

## Weather and mandi outlooks

The API orchestrates separate components through `app/decision_engine.py`.
`app/model.py` is the trained Random Forest suitability classifier. Its exact
training features, in order, are `N`, `P`, `K`, `temperature`, `humidity`,
`ph`, and `rainfall`; labels come from the public Crop Recommendation Dataset.
The training CSV has exactly those seven numeric columns plus `label`.
Training and inference share the same ordered numeric feature preparation;
no imputation or fabricated feature values are used. EC, organic carbon,
texture, water availability, location and forecasts do not appear in that
dataset and are not classifier features.
The model does not use saved farm soil type, district, water source, or farmer
outcomes. The dataset publisher does not define consistent units or periods
for every feature, so these predictions are only prototype screening scores.

The decision engine applies hard gates before ranking: crop/season rules,
positive production history for the farm's district and season, and a recorded
water source or irrigation method for crops marked high water-demand. Missing
district evidence does not count as proof of suitability. The water-demand
categories, seasonal mapping, and crop temperature limits in
`app/decision_engine.py` and `app/weather_risk.py` are transparent initial
agronomic rules, not a trained model or a substitute for local extension advice.
The Open-Meteo integration returns a current observation and up to 16 days of
forecast for the geocoded farm location. These are assessed separately for
crop-specific heat thresholds and dry spells. For the selected growing season
beyond that horizon, historical seasonal climate averages may inform the
classifier; they are not presented as a future forecast. If those averages are
unavailable, the API does not fill model weather inputs with arbitrary values.
Rule thresholds are initial, transparent screening heuristics, not
locally-validated agronomic prescriptions.

After hard gates, crops are ranked by the Random Forest's direct, uncalibrated
class probability. The API keeps weather risk as a separate assessment; its
short-range forecast is not blended into a season-long ranking. Regional
history, season and recorded water access are eligibility checks, not score
bonuses; market or yield data cannot override a gate. A recorded water source
does not quantify seasonal availability, so water adequacy remains unverified.
Only the top three feasible crops are returned.

Soil texture is returned as `not_evaluated`: the training dataset lacks soil
texture and the project has no validated crop-by-texture rule table. Farm soil
type is not encoded into numeric classifier columns. Likewise, soil report
measurements outside N/P/K/pH (such as EC and organic carbon) are not currently
extracted or modeled. Do not interpret those limitations as evidence of
compatibility.

`app/market.py` returns recent observed district mandi prices from data.gov.in
Agmarknet as historical context. It is not a future-price forecast.
`app/market_forecasting.py` explicitly reports forecasting unavailable because
the service has no validated, sufficiently long market time series to train and
chronologically evaluate even a baseline. It does not substitute the current
mandi price for a harvest-period price.

`app/yield_prediction.py` uses the DES/APY district crop-production dataset for
a regional historical estimate only when at least three valid district
crop-year yield observations exist. The estimate is the mean of up to five
latest valid years and is labeled in tonnes/hectare; it is not a farm-level
prediction or a trained regression model. Farm-level validated yield training
data is unavailable. `app/profitability.py` is a standalone calculation
requiring expected yield, a forecast harvest price, area, cultivation costs,
and transport costs. Since forecast prices and cost data are not currently
available, net return is explicitly unavailable rather than fabricated.

Weather, yield, and market components return their source and availability
status. The API includes direct uncalibrated model probabilities, the matching
legacy score fields, soil/water status, separate weather risk, available
regional yield estimate, price-forecast status, assumptions, explanations, and
data sources for each recommendation. Missing critical weather, water, market,
or model data marks results provisional or prevents recommendations. A
user-facing response still requires local verification.

### Component flow

`POST /recommend` -> historical climate -> full Random Forest class
probabilities -> current weather and up-to-16-day forecast plus observed mandi context -> regional historical
yield estimates -> market forecast availability check -> decision engine
(input checks, hard agronomic gates, probability ranking, top three) -> API
response. The engine and components are independently testable; the API
integration tests assert classifier, weather, market, and yield outputs reach
the decision engine.

The frontend navigates to `/crop-recommendations/results` after the existing
form receives a successful response. Submitted inputs are kept in browser
history state (not query parameters); a direct refresh securely repeats the
authenticated API request. The dedicated results page presents only the
recommended crop shortlist, plain-language crop descriptions, season, water
demand, and a concise weather-risk note. It does not display uncalibrated
probabilities as success likelihoods or mix weather risk into the ranking.
Retry and empty states are included.

To enable mandi prices, create a data.gov.in API key and set it on the API
service host as `DATA_GOV_IN_API_KEY`. Keep this key server-side; do not add it
to the Vite frontend environment. If it is not configured or no matching
district/crop observations are available, the API returns an explicit
unavailable message while keeping crop suggestions available.

The displayed market comparison is the mean modal price across the latest
seven observed arrival dates compared with the preceding seven observed dates
available in the returned records. A percentage change is omitted when the
comparison period has no observations; this is not a forecast or profit estimate.

The current classifier is still trained on the public crop dataset's N/P/K,
temperature, humidity, pH, and rainfall columns. It does not learn from saved
soil type, water source, farm location, or farmer harvest outcomes. The farm
profile and district history are shown as context, not as trained model
features. Do not describe its output as personalized to those fields until a
validated training dataset links them to crop outcomes.
