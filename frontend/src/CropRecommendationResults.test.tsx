import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CropRecommendationResults from './CropRecommendationResults'
import type { Farm } from './App'
import type { CropRecommendationRequest, CropRecommendationResult } from './lib/cropRecommendations'

const supabaseMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  insert: vi.fn(),
}))

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: { getSession: supabaseMocks.getSession },
    from: () => ({ insert: supabaseMocks.insert }),
  },
}))

const farm: Farm = {
  id: 'farm-1',
  farm_name: 'Farm 1',
  pincode: null,
  state: 'Maharashtra',
  district: 'Pune',
  taluka: null,
  village: 'Pune',
  farm_acres: 2.5,
  soil_type: 'Black soil',
  water_sources: ['Borewell'],
  crops: 'Cotton',
  irrigation_method: 'Drip',
}

const request: CropRecommendationRequest = {
  farm_id: 'farm-1',
  season: 'Kharif',
  nitrogen: 90,
  phosphorus: 42,
  potassium: 43,
  ph: 6.5,
}

const result: CropRecommendationResult = {
  recommendations: [{
    crop: 'rice',
    score: null,
    suitability_score: null,
    model_probability: null,
    model_probability_percent: null,
    model_probability_calibration: 'not_used_regional_yield_history',
    also_reported_locally: true,
    soil_compatibility: {
      status: 'not_evaluated',
      soil_type: 'Black soil',
      reason: 'No validated soil-texture rules.',
    },
    water_compatibility: {
      status: 'compatible_with_recorded_source',
      demand_category: 'high',
      recorded_water_source_or_irrigation: true,
    },
    weather_risk: {
      available: true,
      level: 'low',
      risk_score: 0,
      message: 'Rule-based forecast assessment.',
      current_temperature_c: 28,
      current_heat_threshold_exceeded: false,
      forecast_start: '2026-10-20',
      forecast_end: '2026-11-04',
    },
    yield_estimate: {
      available: true,
      value_tonnes_per_hectare: 3.2,
      observed_years: ['2020-2021', '2021-2022', '2022-2023'],
      method: 'median of annual district yields',
      source: 'DES/APY district crop-production dataset',
      limitation: 'Historical district median, not a farm-specific prediction.',
    },
    price_forecast: { available: false, message: 'Unavailable.' },
    profitability: { available: false, net_return_inr: null, message: 'Unavailable.' },
    explanations: ['District history supports rice.'],
    assumptions: ['Class probabilities are uncalibrated.'],
    data_sources: ['Crop Recommendation Dataset', 'Open-Meteo'],
  }],
  season: 'Kharif',
  model_warning: null,
  farm: {
    farm_name: 'Farm 1',
    state: 'Maharashtra',
    district: 'Pune',
    village: 'Pune',
    farm_acres: 2.5,
    soil_type: 'Black soil',
    water_sources: ['Borewell'],
    irrigation_method: 'Drip',
    crops: 'Cotton',
  },
  district_history: {
    dataset_season: 'Kharif',
    years: ['2021-2022', '2022-2023'],
    crops: [{ crop: 'Rice', years_reported: 2, latest_year: '2022-2023' }],
  },
  climate: {
    location: 'Pune',
    years: 10,
    temperature: 25,
    humidity: 60,
    rainfall: 100,
  },
  forecast: {
    available: true,
    source: 'Open-Meteo',
    location: 'Pune',
    fetched_at: '2026-10-20T10:00:00Z',
    current: {
      observed_at: '2026-10-20T12:00',
      temperature_c: 28,
      apparent_temperature_c: 30,
      humidity_percent: 60,
      rainfall_mm: 0,
      wind_speed_kmh: 10,
    },
    days: [{
      date: '2026-10-20',
      temperature_max: 30,
      temperature_min: 20,
      rainfall: 0,
    }],
  },
  market_outlook: {
    available: false,
    message: 'No market data.',
    source: 'data.gov.in Agmarknet',
    crops: [],
  },
  decision: {
    provisional: true,
    provisional_reasons: ['Price forecast unavailable.'],
    message: 'Review assumptions.',
    excluded: [],
  },
  notice: 'Recommendations are not a guarantee.',
}

describe('CropRecommendationResults', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CROP_API_URL', 'http://localhost:8000')
    supabaseMocks.getSession.mockResolvedValue({
      data: { session: { access_token: 'test-token', user: { id: 'user-1' } } },
      error: null,
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows a simple crop shortlist with descriptive information, not raw model scores', () => {
    render(
      <CropRecommendationResults
        farm={farm}
        request={request}
        initialResult={result}
        onBack={vi.fn()}
      />
    )

    expect(screen.getByRole('heading', { name: 'Recommended crops' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Rice' })).toBeTruthy()
    expect(screen.getByText(/A cereal crop grown for its edible grain/)).toBeTruthy()
    expect(screen.getByText('Grown in this district')).toBeTruthy()
    expect(screen.getByText('High demand')).toBeTruthy()
    expect(screen.getByText('Past district yield')).toBeTruthy()
    expect(screen.getByText(/3\.2 tonnes\/hectare/)).toBeTruthy()
    expect(screen.getByText(/2020-2021, 2021-2022, 2022-2023/)).toBeTruthy()
    expect(screen.queryByText(/Random Forest class probability/)).toBeNull()
    expect(screen.queryByText(/decision score/)).toBeNull()
    expect(screen.queryByText(/Current weather and forecast/)).toBeNull()
  })

  it('labels unknown water demand as not assessed', () => {
    render(
      <CropRecommendationResults
        farm={farm}
        request={request}
        initialResult={{
          ...result,
          recommendations: [{
            ...result.recommendations[0],
            water_compatibility: {
              ...result.recommendations[0].water_compatibility,
              demand_category: 'unknown',
            },
          }],
        }}
        onBack={vi.fn()}
      />
    )

    expect(screen.getByText('Not assessed')).toBeTruthy()
  })

  it('shows an honest empty-result state and returns to the form', () => {
    const onBack = vi.fn()
    render(
      <CropRecommendationResults
        farm={farm}
        request={request}
        initialResult={{ ...result, recommendations: [] }}
        onBack={onBack}
      />
    )

    expect(screen.getByText(/No crops have enough recent district yield records/)).toBeTruthy()
    expect(screen.queryByText(/Random Forest class probability/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Back to crop recommendation form/ }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('shows an error and retries the authenticated API request', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ detail: 'Weather service unavailable.' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => result,
      })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <CropRecommendationResults
        farm={farm}
        request={request}
        initialResult={null}
        onBack={vi.fn()}
      />
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Weather service unavailable.')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Your shortlist' })).toBeTruthy()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/recommend')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
      body: JSON.stringify(request),
    })
  })
})
