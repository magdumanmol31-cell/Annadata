# Annadata 🌱

**A Smart Agriculture Platform for Farmers**

Annadata is a web application designed to help farmers manage their farm information and access a digital farming dashboard. It uses Supabase for authentication, data storage, and backend services.

## Features

- **User Authentication:** Supabase-powered authentication.
- **Farmer Profile Setup:** Save farm location, acreage, soil type, water sources, crops, and irrigation details.
- **Soil Report Upload:** Upload supported soil report files to private Supabase Storage.
- **Farmer Dashboard:** Access a dashboard after completing farm setup.
- **Secure Data Access:** Supabase Row Level Security policies protect farmer-specific records.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | React, TypeScript |
| Build Tool | Vite |
| Backend and Database | Supabase |
| Authentication | Supabase Auth |
| File Storage | Supabase Storage |
| Machine Learning | Planned / under development |

## Project Structure

```text
Annadata/
├── frontend/
│   ├── src/
│   │   ├── lib/
│   │   ├── App.tsx
│   │   ├── Auth.tsx
│   │   ├── FarmSetup.tsx
│   │   └── FarmerDashboard.tsx
│   └── .gitignore
├── ml_service/
├── supabase/
│   └── migrations/
└── README.md
```

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/magdumanmol31-cell/Annadata.git
cd Annadata/frontend
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env.local` file inside the `frontend` folder:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
```

Use your own Supabase project credentials. Never commit actual credentials or secret keys.

### 4. Start the development server

```bash
npm run dev
```

Open the local URL displayed by Vite in your browser.

## Database and Storage

Annadata uses Supabase for farmer profile records and private soil report storage. Database access is protected with Row Level Security policies so authenticated farmers can access their own records.

## Future Enhancements

- Machine-learning-based crop recommendations.
- Soil health analysis.
- Crop disease detection using images.
- Crop yield prediction.
- Weather-based farming insights.
- Agricultural market price forecasting.

*These are planned enhancements, not claims of currently deployed ML functionality.*

## Project Status

The authentication, farmer profile setup, Supabase integration, soil report upload, and farmer dashboard foundation have been developed. Further features are planned.

---

**Built as an agriculture technology project — Annadata.**