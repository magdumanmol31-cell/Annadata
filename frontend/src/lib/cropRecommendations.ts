import { supabase } from './supabase'

export type CropSeason = 'Kharif' | 'Rabi' | 'Zaid'

export type CropRecommendationRequest = {
  farm_id: string
  season: CropSeason
  nitrogen: number | null
  phosphorus: number | null
  potassium: number | null
  ph: number | null
}

export type CropRecommendation = {
  crop: string
  score?: number | null
  suitability_score?: number | null
  model_probability?: number | null
  model_probability_percent?: number | null
  model_probability_calibration?: string
  scoring?: {
    method: string
    used_factors: string[]
  }
  also_reported_locally: boolean
  soil_compatibility: {
    status: string
    soil_type: string | null
    reason: string
  }
  water_compatibility: {
    status: string
    demand_category: string
    recorded_water_source_or_irrigation: boolean
  }
  weather_risk: {
    available: boolean
    level: string
    risk_score: number | null
    message: string
    current_temperature_c?: number | null
    current_heat_threshold_exceeded?: boolean
    forecast_start?: string | null
    forecast_end?: string | null
  }
  yield_estimate: {
    available: boolean
    value_tonnes_per_hectare?: number
    observed_years?: string[]
    method?: string
    source?: string
    limitation?: string
    message?: string
  }
  price_forecast: {
    available: boolean
    message?: string
  }
  profitability: {
    available: boolean
    net_return_inr: number | null
    message?: string
  }
  explanations: string[]
  assumptions: string[]
  data_sources: string[]
}

export type CropRecommendationResult = {
  recommendations: CropRecommendation[]
  season: CropSeason
  model_warning: string | null
  farm: {
    farm_name: string
    state: string
    district: string
    village: string
    farm_acres: number
    soil_type: string
    water_sources: string[]
    irrigation_method: string | null
    crops: string | null
  }
  district_history: {
    dataset_season: string
    years: string[]
    crops: Array<{
      crop: string
      years_reported: number
      latest_year: string
    }>
  }
  climate: {
    location: string
    years: number
    temperature: number
    humidity: number
    rainfall: number
  } | null
  forecast: {
    available: boolean
    message?: string
    source: string
    location?: string
    fetched_at?: string
    current?: {
      observed_at?: string
      temperature_c?: number | null
      apparent_temperature_c?: number | null
      humidity_percent?: number | null
      rainfall_mm?: number | null
      wind_speed_kmh?: number | null
    } | null
    rainy_days?: number
    total_rainfall?: number
    average_high?: number
    average_low?: number
    days: Array<{
      date: string
      temperature_max: number
      temperature_min: number
      rainfall: number
    }>
  }
  market_outlook: {
    available: boolean
    message: string | null
    source: string
    window_days?: number
    crops: Array<{
      crop: string
      latest_date: string
      latest_district_average_price: number
      recent_average_price: number
      previous_average_price: number | null
      change_percent: number | null
      markets: string[]
      observed_days: number
      unit: string
    }>
  }
  decision?: {
    provisional: boolean
    provisional_reasons?: string[]
    message: string
    excluded?: Array<{ crop: string; reason: string }>
  }
  ranking_basis?: string
  notice: string
}

type ApiError = { detail?: string }

function apiBaseUrl(): string {
  const url = import.meta.env.VITE_CROP_API_URL?.trim().replace(/\/+$/, '')
  if (!url) {
    throw new Error(
      'Crop recommendations are not configured. Set VITE_CROP_API_URL and restart the frontend.'
    )
  }
  return url
}

export async function requestCropRecommendations(
  request: CropRecommendationRequest
): Promise<CropRecommendationResult> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const token = data.session?.access_token
  if (!token) {
    throw new Error('Your session has expired. Sign in again to continue.')
  }

  const response = await fetch(`${apiBaseUrl()}/recommend`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
  })
  if (!response.ok) {
    const body = await response.json() as ApiError
    throw new Error(
      body.detail
      || `The recommendation service returned an error (${response.status}).`
    )
  }
  return await response.json() as CropRecommendationResult
}
