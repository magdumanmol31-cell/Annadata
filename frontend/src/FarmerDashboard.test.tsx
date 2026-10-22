import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FarmerDashboard from './FarmerDashboard'

vi.mock('./ExpenseTracker', () => ({
  default: ({ farm }: { farm: { farm_name: string } }) => (
    <div aria-label={`Expense tracker for ${farm.farm_name}`} />
  ),
}))

vi.mock('./CropRecommendation', () => ({
  default: ({ farm, onBack, onResults }: {
    farm: { farm_name: string }
    onBack: () => void
    onResults: (result: unknown, request: unknown) => void
  }) => (
    <main aria-label="Crop recommendation page">
      <h1>Crop recommendations for {farm.farm_name}</h1>
      <button
        type="button"
        onClick={() => onResults(
          { recommendations: [{ crop: 'rice' }] },
          { farm_id: 'farm-1', season: 'Kharif', nitrogen: 90, phosphorus: 42, potassium: 43, ph: 6.5 }
        )}
      >
        Submit recommendations
      </button>
      <button type="button" onClick={onBack}>Back to dashboard</button>
    </main>
  ),
}))

vi.mock('./CropRecommendationResults', () => ({
  default: ({ request, onBack }: {
    request: { farm_id: string } | null
    onBack: () => void
  }) => (
    <main aria-label="Crop recommendation results page">
      <h1>Crop recommendation results</h1>
      <p>Farm request: {request?.farm_id}</p>
      <button type="button" onClick={onBack}>Back to crop recommendation form</button>
    </main>
  ),
}))

const farm = {
  id: 'farm-1',
  farm_name: 'Farm 1',
  pincode: '411001',
  state: 'Maharashtra',
  district: 'Pune',
  taluka: null,
  village: 'Pune',
  farm_acres: 2.5,
  soil_type: 'Black soil',
  water_sources: ['Borewell'],
  crops: 'Cotton',
  irrigation_method: null,
}

describe('FarmerDashboard', () => {
  afterEach(() => {
    cleanup()
    window.history.replaceState({}, '', '/')
  })

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the farmer services and welcome message', () => {
    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={farm}
      />
    )

    expect(screen.getByRole('heading', { name: 'Welcome, Asha' })).toBeTruthy()
    expect(screen.getByText('Viewing Farm 1 · Pune, Pune')).toBeTruthy()
    expect(screen.getByText('Black soil')).toBeTruthy()
    expect(screen.getByText('Borewell')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Weather for Farm 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Crop recommendation/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Disease prediction/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Market price/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Government schemes/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Fertilizer and soil advice/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Farm expense/ })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /Weather/ })).toBeNull()
  })

  it('shows a preview when a farm feature is selected', async () => {
    const user = userEvent.setup()
    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={farm}
      />
    )

    await user.click(screen.getByRole('button', { name: /Market price/ }))
    expect(screen.getByRole('heading', { name: 'Market price' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Disease prediction/ }))
    expect(screen.getByRole('heading', { name: 'Disease prediction' })).toBeTruthy()
  })

  it('opens farm expenses as a separate page and returns to the dashboard', async () => {
    const user = userEvent.setup()
    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={farm}
      />
    )

    await user.click(screen.getByRole('button', { name: /Farm expense/ }))

    expect(screen.getByRole('main', { name: 'Farm expense page' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Farm expenses' })).toBeTruthy()
    expect(screen.getByLabelText('Expense tracker for Farm 1')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Welcome, Asha' })).toBeNull()

    await user.click(screen.getByRole('button', { name: /Back to dashboard/ }))
    expect(screen.getByRole('heading', { name: 'Welcome, Asha' })).toBeTruthy()
  })

  it('opens crop recommendations as a separate page and returns to the dashboard', async () => {
    const user = userEvent.setup()
    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={farm}
      />
    )

    await user.click(screen.getByRole('button', { name: /Crop recommendation/ }))

    expect(screen.getByRole('main', { name: 'Crop recommendation page' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Crop recommendations for Farm 1' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Back to dashboard/ }))
    expect(screen.getByRole('heading', { name: 'Welcome, Asha' })).toBeTruthy()
  })

  it('navigates successful form submissions to the separate results route', async () => {
    const user = userEvent.setup()
    render(<FarmerDashboard farmerName="Asha" farm={farm} />)

    await user.click(screen.getByRole('button', { name: /Crop recommendation/ }))
    await user.click(screen.getByRole('button', { name: 'Submit recommendations' }))

    expect(window.location.pathname).toBe('/crop-recommendations/results')
    expect(window.location.search).toBe('')
    expect(window.history.state.cropRecommendationRequest).toMatchObject({
      farm_id: 'farm-1',
      nitrogen: 90,
    })
    expect(screen.getByRole('main', { name: 'Crop recommendation results page' })).toBeTruthy()
    expect(screen.getByText('Farm request: farm-1')).toBeTruthy()
  })

  it('restores the authenticated request from history state on the results route', () => {
    window.history.replaceState(
      {
        cropRecommendationRequest: {
          farm_id: 'farm-1',
          season: 'Kharif',
          nitrogen: 90,
          phosphorus: 42,
          potassium: 43,
          ph: 6.5,
        },
      },
      '',
      '/crop-recommendations/results'
    )
    render(<FarmerDashboard farmerName="Asha" farm={farm} />)

    expect(screen.getByRole('main', { name: 'Crop recommendation results page' })).toBeTruthy()
    expect(screen.getByText('Farm request: farm-1')).toBeTruthy()
  })

  it('restores null soil values from history state for a regional shortlist', () => {
    window.history.replaceState(
      {
        cropRecommendationRequest: {
          farm_id: 'farm-1',
          season: 'Kharif',
          nitrogen: null,
          phosphorus: null,
          potassium: null,
          ph: null,
        },
      },
      '',
      '/crop-recommendations/results'
    )
    render(<FarmerDashboard farmerName="Asha" farm={farm} />)

    expect(screen.getByRole('main', { name: 'Crop recommendation results page' })).toBeTruthy()
    expect(screen.getByText('Farm request: farm-1')).toBeTruthy()
  })

  it('loads weather for the selected farm location', async () => {
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{
            name: 'Pune',
            latitude: 18.52,
            longitude: 73.86,
            country_code: 'IN',
            admin1: 'Maharashtra',
            admin2: 'Pune',
          }],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 28,
            apparent_temperature: 30,
            relative_humidity_2m: 60,
            precipitation: 0,
            weather_code: 1,
            wind_speed_10m: 8,
          },
          daily: {
            time: ['2026-10-10', '2026-10-11'],
            weather_code: [1, 3],
            temperature_2m_max: [30, 29],
            temperature_2m_min: [20, 19],
            precipitation_probability_max: [10, 20],
          },
        }),
      } as Response)

    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={farm}
      />
    )

    expect(await screen.findByText('28°C')).toBeTruthy()
    expect(screen.getAllByText('Partly cloudy').length).toBeGreaterThan(0)
    expect(screen.getByText('Humidity 60%')).toBeTruthy()
    expect(screen.getByText('20% rain chance')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0][0])).toContain('name=Pune')
    expect(String(fetchMock.mock.calls[1][0])).toContain('latitude=18.52')
  })

  it('falls back to district weather when a small village is not found', async () => {
    const villageFarm = {
      ...farm,
      village: 'Gurunanak Nagar',
      district: 'Solapur',
    }
    const fetchMock = vi.mocked(fetch)
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{
            name: 'Solapur',
            latitude: 17.66,
            longitude: 75.91,
            country_code: 'IN',
            admin1: 'Maharashtra',
            admin2: 'Solapur',
          }],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 27,
            apparent_temperature: 29,
            relative_humidity_2m: 55,
            precipitation: 0,
            weather_code: 0,
            wind_speed_10m: 7,
          },
          daily: {
            time: ['2026-10-10'],
            weather_code: [0],
            temperature_2m_max: [31],
            temperature_2m_min: [21],
            precipitation_probability_max: [5],
          },
        }),
      } as Response)

    render(
      <FarmerDashboard
        farmerName="Asha"
        farm={villageFarm}
      />
    )

    expect(await screen.findByText('27°C')).toBeTruthy()
    expect(screen.getByText('Village not found; showing weather near Solapur.')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(String(fetchMock.mock.calls[0][0])).toContain('name=Gurunanak+Nagar')
    expect(String(fetchMock.mock.calls[1][0])).toContain('Gurunanak+Nagar+Solapur')
    expect(String(fetchMock.mock.calls[2][0])).toContain('latitude=17.66')
  })
})
