# 🌱 Annadata — Smart Agriculture Platform

**An intelligent agriculture platform designed to support farmers with digital farm management, crop recommendations, soil report analysis, and agricultural insights.**

Annadata is a full-stack agriculture technology project that combines a React-based farmer dashboard, Supabase backend services, and a Python machine-learning API.

The platform brings together farmer and farm information, soil report processing, crop suitability classification, regional agricultural history, weather risk assessment, and mandi market context.

## ✨ Key Features

### Farmer Management
- Supabase-powered user authentication.
- Farmer and farm profile setup.
- Farm location, acreage, soil type, water sources, crops, and irrigation information.
- Farmer dashboard for accessing farm information.
- Private soil report uploads using Supabase Storage.
- Row Level Security (RLS) for protecting farmer-specific data.

### Crop Recommendation System
- Python FastAPI recommendation service.
- Random Forest crop suitability classifier.
- Soil parameter processing using nitrogen (N), phosphorus (P), potassium (K), and pH inputs.
- Seasonal climate information using historical weather data.
- Crop and season eligibility rules.
- Regional crop production and yield history.
- Weather risk assessment using current observations and short-range forecasts.
- Top-three feasible crop recommendations.

### Soil Report Processing
- PDF and image upload support.
- Text extraction from digital soil reports.
- OCR support for scanned reports using Tesseract.
- Extraction of nitrogen, phosphorus, potassium, and pH values.
- Manual review and correction of extracted values.

### Weather and Market Insights
- Weather information through Open-Meteo.
- Crop-specific weather risk assessment.
- Historical mandi price context using Agmarknet data through data.gov.in.
- Explicit availability messages when market information is unavailable.

### Additional Modules
- Farm expense tracking.
- Regional historical crop yield estimates.
- Market forecasting availability checks.
- Profitability calculation component.

---

## 🛠️ Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | CSS |
| Backend API | Python, FastAPI |
| Machine Learning | Scikit-learn, Random Forest |
| Model Persistence | Joblib |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| File Storage | Supabase Storage |
| Weather Data | Open-Meteo |
| Market Data | data.gov.in / Agmarknet |
| Soil Report Processing | PyMuPDF, Tesseract OCR, Pytesseract |
| Testing | Vitest, Pytest |
| Version Control | Git, GitHub |

---

## 🏗️ Project Architecture

Annadata follows a frontend–backend architecture.

```text
                 ANNADATA PLATFORM
                         |
             +-----------+-----------+
             |                       |
       React Frontend           Supabase
       TypeScript + Vite       Authentication
             |                 PostgreSQL
             |                 File Storage
             |
             | Authenticated API Requests
             |
          FastAPI
        Python Service
             |
       Decision Engine
             |
    +--------+---------+----------------+
    |        |         |                |
 Random   Historical  Weather        Market
 Forest   Crop Data   Assessment     Context
 Model    and Yield   and Risk       and Prices
    |        |         |                |
    +--------+---------+----------------+
                         |
               Crop Recommendation
                   API Response
                         |
                React Results Page
```

The frontend communicates with Supabase for authentication and farm-related data. The FastAPI service validates the authenticated user's access before processing protected requests and retrieving the selected farm information.

The recommendation engine combines model outputs with eligibility checks and supporting agricultural context.

---

## 🤖 Machine Learning Model

Annadata includes a Random Forest classifier trained using the public Crop Recommendation Dataset.

### Model Details

| Parameter | Value |
|---|---|
| Algorithm | Random Forest Classifier |
| Number of estimators | 250 |
| Dataset rows | 2,200 |
| Crop classes | 22 |
| Input features | 7 |
| Evaluation | Stratified grouped 80/20 holdout |
| Random state | 42 |

### Model Input Features

The classifier uses seven numeric features:

1. Nitrogen (N)
2. Phosphorus (P)
3. Potassium (K)
4. Temperature
5. Humidity
6. Soil pH
7. Rainfall

### Evaluation Results

The saved evaluation report records the following results on 440 held-out rows:

| Metric | Result |
|---|---:|
| Accuracy | 99.55% |
| Macro Precision | 99.55% |
| Macro Recall | 99.55% |
| Macro F1-score | 99.55% |

The evaluation groups identical feature vectors so that identical samples do not appear in both training and test sets.

**Important:** These metrics describe performance on the supplied public dataset. They are not real-world farm accuracy estimates or guarantees of crop suitability.

The model probabilities are direct, uncalibrated `predict_proba` outputs. They should be interpreted as prototype suitability estimates rather than guaranteed success probabilities.

### Recommendation Engine

The recommendation workflow includes:

- Seasonal climate input preparation.
- Random Forest crop probability ranking.
- Crop and season eligibility checks.
- Regional historical production evidence.
- Water-access eligibility checks for high-water-demand crops.
- Separate weather risk assessment.
- Regional yield estimates where sufficient historical observations exist.
- Market information and availability checks.
- A shortlist of up to three feasible crops.

The model does not currently learn from farm-specific soil texture, location, water quantity, or farmer harvest outcomes. These limitations are documented in the ML service.

---

## 🌦️ External Data Sources

| Source | Purpose |
|---|---|
| Crop Recommendation Dataset | Training the Random Forest classifier |
| DES/APY district crop-production data | Regional historical crop production and yield |
| Open-Meteo | Historical climate and weather information |
| data.gov.in / Agmarknet | Historical mandi price context |
| Supabase | Farmer, farm, authentication, and storage services |

Dataset sources, attribution, and known licensing limitations are documented in `ml_service/data/README.md`.

---

## 📁 Project Structure

```text
Annadata/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── lib/
│   │   ├── App.tsx
│   │   ├── Auth.tsx
│   │   ├── FarmSetup.tsx
│   │   ├── FarmerDashboard.tsx
│   │   ├── CropRecommendation.tsx
│   │   ├── CropRecommendationResults.tsx
│   │   └── ExpenseTracker.tsx
│   ├── .env.example
│   ├── package.json
│   └── README.md
│
├── ml_service/
│   ├── app/
│   │   ├── artifacts/
│   │   ├── main.py
│   │   ├── model.py
│   │   ├── decision_engine.py
│   │   ├── crop_history.py
│   │   ├── soil_report.py
│   │   ├── weather.py
│   │   ├── weather_risk.py
│   │   ├── market.py
│   │   ├── market_forecasting.py
│   │   ├── yield_prediction.py
│   │   └── profitability.py
│   ├── data/
│   ├── tests/
│   ├── .env.example
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── train.py
│   └── README.md
│
├── supabase/
│   └── migrations/
│
├── Annadata_Project_Architecture_and_Build_Guide.pdf
├── .gitignore
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites

Install the following:

- Node.js and npm.
- Python 3.10 or later.
- A Supabase project.
- Git.

For scanned soil report OCR, install Tesseract OCR on the machine running the ML service.

### 1. Clone the Repository

```bash
git clone https://github.com/magdumanmol31-cell/Annadata.git
cd Annadata
```

### 2. Configure the Frontend

```bash
cd frontend
npm install
```

Create a `.env.local` file using `.env.example` as a reference.

Configure:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_or_publishable_key
VITE_CROP_API_URL=http://localhost:8000
```

Use your own Supabase project credentials.

### 3. Start the Frontend

```bash
npm run dev
```

Open the local URL displayed by Vite.

### 4. Configure the ML Service

Open another terminal from the project root:

```bash
cd ml_service
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
```

Create the backend environment configuration using `.env.example`.

Configure:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_ANON_KEY=your_supabase_anon_key
CROP_ALLOWED_ORIGINS=http://localhost:5173
DATA_GOV_IN_API_KEY=your_optional_api_key
```

`DATA_GOV_IN_API_KEY` is optional and enables mandi price context.

For scanned PDF or image processing, install Tesseract OCR and configure `TESSERACT_CMD` if it is not installed in a standard location.

### 5. Start the FastAPI Service

From the `ml_service` directory:

```bash
uvicorn app.main:app --reload --port 8000
```

The API will be available locally at:

```text
http://localhost:8000
```

Health endpoint:

```text
http://localhost:8000/health
```

Configure the frontend's `VITE_CROP_API_URL` to point to the running API.

### 6. Supabase Setup

Create and configure your own Supabase project.

Apply the SQL migrations in:

```text
supabase/migrations/
```

Configure the required authentication, database permissions, Row Level Security policies, and private Storage bucket according to the project setup.

---

## 🧪 Testing

### Frontend Tests

From the `frontend` directory:

```bash
npm test
```

### Backend Tests

From the `ml_service` directory:

```bash
python -m pytest
```

### Model Evaluation and Training

```bash
python train.py
```

This evaluates the classifier, trains it using the full dataset, and saves the model artifact and evaluation report under:

```text
app/artifacts/
```

---

## ⚠️ Current Limitations

Annadata is a prototype agriculture decision-support project. Its outputs should be reviewed before making farming decisions.

- The classifier uses a public dataset and has not been validated against real farm outcomes.
- Dataset measurement units and rainfall periods are not fully specified by the publisher.
- Soil texture, electrical conductivity, organic carbon, and other soil properties are not currently modeled.
- Regional historical yield estimates are not farm-level yield predictions.
- Weather risk thresholds are initial screening rules, not locally validated agronomic prescriptions.
- Recorded water access does not establish actual seasonal water availability.
- Mandi prices are historical context, not harvest-period price forecasts.
- Market forecasting and profitability outputs remain unavailable when validated input data is insufficient.

Farmers should verify recommendations with local agricultural experts.

---

## 🔮 Future Improvements

Potential areas for further development include:

- Validation using real farm-level soil and crop outcome data.
- Improved location-specific crop recommendations.
- More comprehensive soil health analysis.
- Better seasonal weather and climate risk modeling.
- Reliable harvest-period market price forecasting.
- Farm-level yield prediction using validated datasets.
- More comprehensive profitability analysis.
- Expanded testing and deployment infrastructure.

---

## 📚 Documentation

Additional project documentation:

- [Project Architecture and Build Guide](./Annadata_Project_Architecture_and_Build_Guide.pdf)
- [Frontend Documentation](./frontend/README.md)
- [ML Service Documentation](./ml_service/README.md)
- [Dataset Sources and Licensing Notes](./ml_service/data/README.md)

---

## 👨‍💻 Project

**Annadata — Smart Agriculture Platform**

Developed as an agriculture technology project combining full-stack web development, machine learning, and agricultural data analysis.

**GitHub Repository:** https://github.com/magdumanmol31-cell/Annadata
