import { useEffect, useState } from 'react'
import type { Farm } from './App'
import ExpenseTracker from './ExpenseTracker'
import CropRecommendation from './CropRecommendation'
import CropRecommendationResults from './CropRecommendationResults'
import type {
  CropRecommendationRequest,
  CropRecommendationResult,
} from './lib/cropRecommendations'

type DashboardFeature = {
  name: string
  icon: string
  description: string
}

const features: DashboardFeature[] = [
  {
    name: 'Crop recommendation',
    icon: '🌱',
    description: 'Crop ideas based on your farm location, soil, and growing conditions.',
  },
  {
    name: 'Disease prediction',
    icon: '🪲',
    description: 'Identify crop disease risks and learn what signs to watch for.',
  },
  {
    name: 'Fertilizer and soil advice',
    icon: '🌾',
    description: 'Get soil-health and fertilizer guidance tailored to this farm.',
  },
  {
    name: 'Market price',
    icon: '📈',
    description: 'Check crop prices and compare nearby market trends.',
  },
  {
    name: 'Farm expense',
    icon: '💰',
    description: 'Record farm costs and track seasonal spending.',
  },
  {
    name: 'Government schemes',
    icon: '🏛️',
    description: 'Find agricultural schemes and support that may suit you.',
  },
]
const cropRecommendationFeature = features.find(
  (feature) => feature.name === 'Crop recommendation'
)!
const cropFormPath = '/crop-recommendations'
const cropResultsPath = '/crop-recommendations/results'

function storedRecommendationRequest(farmId: string): CropRecommendationRequest | null {
  const state: unknown = window.history.state
  if (!state || typeof state !== 'object' || !('cropRecommendationRequest' in state)) {
    return null
  }
  const request = state.cropRecommendationRequest
  if (
    !request
    || typeof request !== 'object'
    || !('farm_id' in request)
    || request.farm_id !== farmId
    || !('season' in request)
    || !['Kharif', 'Rabi', 'Zaid'].includes(String(request.season))
    || !('nitrogen' in request)
    || !('phosphorus' in request)
    || !('potassium' in request)
    || !('ph' in request)
    || ![request.nitrogen, request.phosphorus, request.potassium, request.ph]
      .every((value) => (
        value === null || (typeof value === 'number' && Number.isFinite(value))
      ))
  ) {
    return null
  }
  return request as CropRecommendationRequest
}

type GeocodingResult = {
  name: string
  latitude: number
  longitude: number
  country_code: string
  admin1?: string
  admin2?: string
}

type ForecastDay = {
  date: string
  description: string
  high: number
  low: number
  rainChance: number | null
}

type WeatherReport = {
  place: string
  locationNote: string | null
  temperature: number
  feelsLike: number
  humidity: number
  rain: number
  windSpeed: number
  description: string
  days: ForecastDay[]
}

type WeatherState =
  | { farmId: string; status: 'loaded'; report: WeatherReport }
  | { farmId: string; status: 'error'; message: string }

type GeocodingResponse = {
  results?: GeocodingResult[]
}

type ForecastResponse = {
  current?: {
    temperature_2m?: number
    apparent_temperature?: number
    relative_humidity_2m?: number
    precipitation?: number
    weather_code?: number
    wind_speed_10m?: number
  }
  daily?: {
    time?: string[]
    weather_code?: number[]
    temperature_2m_max?: number[]
    temperature_2m_min?: number[]
    precipitation_probability_max?: (number | null)[]
  }
}

function weatherDescription(code: number): string {
  if (code === 0) return 'Clear sky'
  if ([1, 2, 3].includes(code)) return 'Partly cloudy'
  if ([45, 48].includes(code)) return 'Fog'
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle'
  if ([61, 63, 65, 66, 67].includes(code)) return 'Rain'
  if ([71, 73, 75, 77].includes(code)) return 'Snow'
  if ([80, 81, 82].includes(code)) return 'Rain showers'
  if ([85, 86].includes(code)) return 'Snow showers'
  if ([95, 96, 99].includes(code)) return 'Thunderstorm'
  return 'Conditions unavailable'
}

function numberOrThrow(value: number | undefined, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Weather service did not return ${label}.`)
  }
  return value
}

function bestFarmLocation(
  results: GeocodingResult[],
  farm: Farm,
  searchName: string
): GeocodingResult | null {
  const indianLocations = results.filter(
    (result) => result.country_code?.toUpperCase() === 'IN'
  )

  if (!indianLocations.length) return null

  const normalizedDistrict = farm.district.trim().toLowerCase()
  const normalizedState = farm.state.trim().toLowerCase()
  const normalizedVillage = farm.village.trim().toLowerCase()
  const normalizedSearchName = searchName.trim().toLowerCase()
  const ranked = indianLocations.map((result) => {
    const score =
      (result.admin2?.trim().toLowerCase() === normalizedDistrict ? 2 : 0) +
      (result.admin1?.trim().toLowerCase() === normalizedState ? 1 : 0) +
      (result.name.trim().toLowerCase() === normalizedVillage ? 4 : 0) +
      (result.name.trim().toLowerCase() === normalizedSearchName ? 2 : 0)
    return { result, score }
  }).sort((left, right) => right.score - left.score)

  return ranked[0]?.result ?? null
}

async function fetchFarmWeather(
  farm: Farm,
  signal: AbortSignal
): Promise<WeatherReport> {
  const searchNames = [...new Set([
    farm.village.trim(),
    `${farm.village.trim()} ${farm.district.trim()} ${farm.state.trim()}`.trim(),
    `${farm.district.trim()} ${farm.state.trim()}`.trim(),
    farm.district.trim(),
  ].filter(Boolean))]
  let location: GeocodingResult | null = null

  for (const searchName of searchNames) {
    const locationUrl = new URL('https://geocoding-api.open-meteo.com/v1/search')
    locationUrl.search = new URLSearchParams({
      name: searchName,
      count: '10',
      language: 'en',
      format: 'json',
    }).toString()

    const locationResponse = await fetch(locationUrl, { signal })
    if (!locationResponse.ok) {
      throw new Error('The location lookup service is unavailable. Please try again.')
    }
    const locationData = await locationResponse.json() as GeocodingResponse
    const results = Array.isArray(locationData.results) ? locationData.results : []
    location = bestFarmLocation(results, farm, searchName)
    if (location) break
  }

  if (!location) {
    throw new Error(
      `Could not find weather for ${farm.village} or ${farm.district}, ${farm.state}. Check this farm's location details.`
    )
  }

  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast')
  forecastUrl.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    forecast_days: '5',
    timezone: 'auto',
  }).toString()

  const forecastResponse = await fetch(forecastUrl, { signal })
  if (!forecastResponse.ok) {
    throw new Error('The weather service is unavailable. Please try again.')
  }
  const forecast = await forecastResponse.json() as ForecastResponse
  const current = forecast.current
  const daily = forecast.daily
  const times = daily?.time
  const highs = daily?.temperature_2m_max
  const lows = daily?.temperature_2m_min
  const codes = daily?.weather_code

  if (!current || !times?.length || !highs || !lows || !codes) {
    throw new Error('The weather service returned incomplete forecast data.')
  }

  const days = times.map((date, index) => ({
    date,
    description: weatherDescription(numberOrThrow(codes[index], 'a forecast condition')),
    high: numberOrThrow(highs[index], 'a forecast high temperature'),
    low: numberOrThrow(lows[index], 'a forecast low temperature'),
    rainChance: daily?.precipitation_probability_max?.[index] ?? null,
  }))

  return {
    place: [location.name, farm.district].filter(Boolean).join(', '),
    locationNote:
      location.name.trim().toLowerCase() === farm.village.trim().toLowerCase()
        ? null
        : `Village not found; showing weather near ${farm.district}.`,
    temperature: numberOrThrow(current.temperature_2m, 'the current temperature'),
    feelsLike: numberOrThrow(current.apparent_temperature, 'the feels-like temperature'),
    humidity: numberOrThrow(current.relative_humidity_2m, 'the humidity'),
    rain: numberOrThrow(current.precipitation, 'the current precipitation'),
    windSpeed: numberOrThrow(current.wind_speed_10m, 'the wind speed'),
    description: weatherDescription(numberOrThrow(current.weather_code, 'the current condition')),
    days,
  }
}

export default function FarmerDashboard({
  farmerName,
  farm,
}: {
  farmerName: string
  farm: Farm
}) {
  const [activeFeature, setActiveFeature] = useState<DashboardFeature | null>(() =>
    window.location.pathname.startsWith(cropFormPath)
      ? cropRecommendationFeature
      : null
  )
  const [showCropResults, setShowCropResults] = useState(
    () => window.location.pathname === cropResultsPath
  )
  const [recommendationRequest, setRecommendationRequest] =
    useState<CropRecommendationRequest | null>(() =>
      storedRecommendationRequest(farm.id)
    )
  const [recommendationResult, setRecommendationResult] =
    useState<CropRecommendationResult | null>(null)
  const [weatherState, setWeatherState] = useState<WeatherState | null>(null)

  useEffect(() => {
    function handleRouteChange() {
      const path = window.location.pathname
      if (path === cropResultsPath || path === cropFormPath) {
        setActiveFeature(cropRecommendationFeature)
        setShowCropResults(path === cropResultsPath)
        setRecommendationRequest(storedRecommendationRequest(farm.id))
      } else {
        setActiveFeature(null)
        setShowCropResults(false)
      }
    }
    window.addEventListener('popstate', handleRouteChange)
    return () => window.removeEventListener('popstate', handleRouteChange)
  }, [farm.id])

  function navigateToDashboard() {
    window.history.pushState({}, '', '/')
    setActiveFeature(null)
    setShowCropResults(false)
    setRecommendationRequest(null)
    setRecommendationResult(null)
  }

  function navigateToCropForm() {
    window.history.pushState({}, '', cropFormPath)
    setActiveFeature(cropRecommendationFeature)
    setShowCropResults(false)
    setRecommendationResult(null)
  }

  function navigateToCropResults(
    result: CropRecommendationResult,
    request: CropRecommendationRequest
  ) {
    window.history.replaceState(
      { cropRecommendationRequest: request },
      '',
      cropFormPath
    )
    window.history.pushState(
      { cropRecommendationRequest: request },
      '',
      cropResultsPath
    )
    setRecommendationRequest(request)
    setRecommendationResult(result)
    setShowCropResults(true)
  }

  useEffect(() => {
    const controller = new AbortController()

    void fetchFarmWeather(farm, controller.signal)
      .then((report) => {
        setWeatherState({ farmId: farm.id, status: 'loaded', report })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setWeatherState({
          farmId: farm.id,
          status: 'error',
          message: error instanceof Error
            ? error.message
            : 'Could not load weather for this farm. Please try again.',
        })
      })

    return () => controller.abort()
  }, [farm])

  const currentFarmWeather =
    weatherState?.farmId === farm.id ? weatherState : null
  const weatherLoading = currentFarmWeather === null
  const weather =
    currentFarmWeather?.status === 'loaded' ? currentFarmWeather.report : null
  const weatherError =
    currentFarmWeather?.status === 'error' ? currentFarmWeather.message : ''

  if (showCropResults && activeFeature?.name === 'Crop recommendation') {
    return (
      <CropRecommendationResults
        farm={farm}
        request={recommendationRequest}
        initialResult={recommendationResult}
        onBack={() => {
          window.history.replaceState(
            { cropRecommendationRequest: recommendationRequest },
            '',
            cropFormPath
          )
          setActiveFeature(cropRecommendationFeature)
          setShowCropResults(false)
        }}
      />
    )
  }

  if (activeFeature?.name === 'Crop recommendation') {
    return (
      <CropRecommendation
        key={farm.id}
        farm={farm}
        initialRequest={recommendationRequest}
        onBack={navigateToDashboard}
        onResults={navigateToCropResults}
      />
    )
  }

  if (activeFeature?.name === 'Farm expense') {
    return (
      <main className="farmer-expense-page" aria-label="Farm expense page">
        <header className="farmer-expense-page-heading">
          <button
            className="farmer-expense-back"
            type="button"
            onClick={() => setActiveFeature(null)}
          >
            <span aria-hidden="true">←</span>
            Back to dashboard
          </button>
          <p className="eyebrow">FARM MANAGEMENT</p>
          <h1>Farm expenses</h1>
          <p>
            Record and review spending for {farm.farm_name} · {farm.village}, {farm.district}.
          </p>
        </header>
        <ExpenseTracker key={farm.id} farm={farm} />
      </main>
    )
  }

  return (
    <section className="farmer-dashboard" aria-label="Farmer dashboard">
      <header className="farmer-dashboard-heading">
        <div>
          <p className="eyebrow">YOUR FARMER DASHBOARD</p>
          <h1>Welcome, {farmerName}</h1>
          <p>
            Viewing {farm.farm_name} · {farm.village}, {farm.district}
          </p>
        </div>
        <div className="farmer-dashboard-heading-mark">
          <span aria-hidden="true">🌿</span>
          <span>GROW WITH ANNADATA</span>
        </div>
      </header>

      <div className="farmer-dashboard-main">
        <div className="farm-overview">
          <section className="selected-farm-summary" aria-label="Selected farm details">
            <div>
              <p className="farmer-dashboard-content-eyebrow">CURRENT FARM</p>
              <h2>{farm.farm_name}</h2>
              <p>{farm.village}, {farm.taluka ? `${farm.taluka}, ` : ''}{farm.district}, {farm.state}</p>
            </div>
            <dl>
              <div><dt>Area</dt><dd>{farm.farm_acres} acres</dd></div>
              <div><dt>Soil</dt><dd>{farm.soil_type}</dd></div>
              <div><dt>Water</dt><dd>{farm.water_sources.join(', ')}</dd></div>
              <div><dt>Crops</dt><dd>{farm.crops || 'Not added'}</dd></div>
            </dl>
          </section>

          <section className="farm-weather-panel" aria-label={`Weather for ${farm.farm_name}`}>
            <div className="farm-weather-heading">
              <div>
                <p className="farmer-dashboard-content-eyebrow">LOCAL CONDITIONS</p>
                <h2>Weather</h2>
              </div>
              <span aria-hidden="true">☀️</span>
            </div>
            {weatherLoading && (
              <p className="farm-weather-message" role="status">
                Loading weather for {farm.farm_name}…
              </p>
            )}
            {weatherError && (
              <p className="farm-weather-error" role="alert">{weatherError}</p>
            )}
            {weather && (
              <>
                <p className="farm-weather-place">{weather.place}</p>
                {weather.locationNote && (
                  <p className="farm-weather-location-note">{weather.locationNote}</p>
                )}
                <div className="farm-weather-current">
                  <strong>{Math.round(weather.temperature)}°C</strong>
                  <span>{weather.description}</span>
                </div>
                <div className="farm-weather-details">
                  <span>Feels {Math.round(weather.feelsLike)}°C</span>
                  <span>Humidity {weather.humidity}%</span>
                  <span>Rain {weather.rain} mm</span>
                  <span>Wind {Math.round(weather.windSpeed)} km/h</span>
                </div>
                <div className="farm-weather-forecast" aria-label="5-day forecast">
                  {weather.days.map((day) => (
                    <article key={day.date}>
                      <strong>
                        {new Date(`${day.date}T12:00:00`).toLocaleDateString(
                          undefined,
                          { weekday: 'short', month: 'short', day: 'numeric' }
                        )}
                      </strong>
                      <span>{day.description}</span>
                      <span>{Math.round(day.high)}° / {Math.round(day.low)}°</span>
                      <span>{day.rainChance === null ? 'Rain chance unavailable' : `${day.rainChance}% rain chance`}</span>
                    </article>
                  ))}
                </div>
                <p className="farm-weather-attribution">
                  Forecast provided by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
                </p>
              </>
            )}
          </section>
        </div>

        <div className="farmer-dashboard-section-heading">
          <div>
            <p className="farmer-dashboard-content-eyebrow">MADE FOR YOUR FARM</p>
            <h2>Farm features</h2>
          </div>
          <p>Open a tool to get more from this farm.</p>
        </div>

        <div className="farmer-dashboard-grid" aria-label="Farmer services">
          {features.map((feature) => (
            <button
              className={`farmer-feature-card${activeFeature?.name === feature.name ? ' active' : ''}`}
              key={feature.name}
              type="button"
              aria-current={activeFeature?.name === feature.name ? 'page' : undefined}
              onClick={() => {
                if (feature.name === 'Crop recommendation') {
                  navigateToCropForm()
                } else {
                  setActiveFeature(feature)
                }
              }}
            >
              <span className="farmer-feature-icon" aria-hidden="true">
                {feature.icon}
              </span>
              <span className="farmer-feature-title">{feature.name}</span>
              <span className="farmer-feature-description">{feature.description}</span>
              <span className={`farmer-feature-status${feature.name === 'Farm expense' || feature.name === 'Crop recommendation' ? ' available' : ''}`}>
                <span aria-hidden="true" />
                {feature.name === 'Farm expense' || feature.name === 'Crop recommendation'
                  ? 'Available now'
                  : 'Coming soon'}
              </span>
            </button>
          ))}
        </div>

        {activeFeature && (
          <div className="farmer-dashboard-selected" aria-live="polite">
            <span className="farmer-dashboard-selected-icon" aria-hidden="true">
              {activeFeature.icon}
            </span>
            <div>
              <p className="farmer-dashboard-content-eyebrow">FEATURE PREVIEW</p>
              <h3>{activeFeature.name}</h3>
              <p>{activeFeature.description}</p>
            </div>
            <span className="farmer-dashboard-selected-status">
              <span aria-hidden="true" />
              In development
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
