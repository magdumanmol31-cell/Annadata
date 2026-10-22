import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CropRecommendation from './CropRecommendation'

const supabaseMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  download: vi.fn(),
  insert: vi.fn(),
}))

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: { getSession: supabaseMocks.getSession },
    from: () => ({ insert: supabaseMocks.insert }),
    storage: { from: () => ({ download: supabaseMocks.download }) },
  },
}))

const farm = {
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
  irrigation_method: null,
}

describe('CropRecommendation', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CROP_API_URL', 'http://localhost:8000')
    supabaseMocks.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'session-token',
          user: { id: 'user-1' },
        },
      },
      error: null,
    })
    supabaseMocks.insert.mockResolvedValue({ error: null })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        recommendations: [{
          crop: 'rice',
          score: 75,
          model_probability_percent: 75,
          also_reported_locally: true,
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
          irrigation_method: null,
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
          days: [
            {
              date: '2026-10-20',
              temperature_max: 30,
              temperature_min: 20,
              rainfall: 0,
            },
          ],
          rainy_days: 0,
          total_rainfall: 0,
          average_high: 30,
          average_low: 20,
        },
        market_outlook: {
          available: true,
          source: 'data.gov.in Agmarknet',
          message: null,
          window_days: 30,
          crops: [{
            crop: 'rice',
            latest_date: '2026-10-19',
            latest_district_average_price: 2400,
            recent_average_price: 2400,
            previous_average_price: 2000,
            change_percent: 20,
            markets: ['Pune'],
            observed_days: 14,
            unit: 'INR per quintal',
          }],
        },
        notice: 'Treat this as a suggestion.',
      }),
    }))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('sends reviewed optional soil inputs and describes the regional shortlist', async () => {
    const user = userEvent.setup()
    render(<CropRecommendation farm={farm} onBack={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('Nitrogen (N)'), { target: { value: '90' } })
    fireEvent.change(screen.getByLabelText('Phosphorus (P)'), { target: { value: '42' } })
    fireEvent.change(screen.getByLabelText('Potassium (K)'), { target: { value: '43' } })
    fireEvent.change(screen.getByLabelText('Soil pH'), { target: { value: '6.5' } })
    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))

    expect(await screen.findByRole('heading', { name: 'Suggested crops' })).toBeTruthy()
    expect(screen.getByText('rice')).toBeTruthy()
    expect(screen.getByText('rice').closest('li')?.textContent).not.toContain('75%')
    expect(screen.queryByText(/Random Forest/)).toBeNull()
    expect(screen.getByText(/Grown in this district/)).toBeTruthy()
    expect(screen.getByText(/Reported crops in Pune/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Near-term weather outlook' })).toBeTruthy()
    expect(screen.getByText(/not a full-season prediction/)).toBeTruthy()
    const marketHeading = screen.getByRole('heading', {
      name: 'Mandi price trends · observed, not forecast',
    })
    expect(marketHeading.parentElement?.textContent).toContain('₹2,400')
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      'http://localhost:8000/recommend',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer session-token' }),
        body: expect.stringContaining('"farm_id":"farm-1"'),
      })
    )
  })

  it('passes the successful API result and submitted values to the results route', async () => {
    const user = userEvent.setup()
    const onResults = vi.fn()
    render(
      <CropRecommendation
        farm={farm}
        onBack={vi.fn()}
        onResults={onResults}
      />
    )
    fireEvent.change(screen.getByLabelText('Nitrogen (N)'), { target: { value: '90' } })
    fireEvent.change(screen.getByLabelText('Phosphorus (P)'), { target: { value: '42' } })
    fireEvent.change(screen.getByLabelText('Potassium (K)'), { target: { value: '43' } })
    fireEvent.change(screen.getByLabelText('Soil pH'), { target: { value: '6.5' } })

    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))

    await waitFor(() => expect(onResults).toHaveBeenCalledTimes(1))
    expect(onResults.mock.calls[0][1]).toMatchObject({
      farm_id: 'farm-1',
      season: 'Kharif',
      nitrogen: 90,
      phosphorus: 42,
      potassium: 43,
      ph: 6.5,
    })
    expect(onResults.mock.calls[0][0].recommendations[0].crop).toBe('rice')
  })

  it('requests recommendations without soil values and stores unknowns as null', async () => {
    const user = userEvent.setup()
    const onResults = vi.fn()
    render(
      <CropRecommendation
        farm={farm}
        onBack={vi.fn()}
        onResults={onResults}
      />
    )

    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))
    await waitFor(() => expect(onResults).toHaveBeenCalledTimes(1))
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string)).toMatchObject({
      nitrogen: null,
      phosphorus: null,
      potassium: null,
      ph: null,
    })
    expect(onResults.mock.calls[0][1]).toMatchObject({
      nitrogen: null,
      phosphorus: null,
      potassium: null,
      ph: null,
    })

    await user.click(screen.getByRole('button', { name: 'Save crop cycle' }))
    await waitFor(() => {
      expect(supabaseMocks.insert).toHaveBeenCalledWith(expect.objectContaining({
        soil_n: null,
        soil_p: null,
        soil_k: null,
        soil_ph: null,
      }))
    })
  })

  it('extracts a saved report and fills soil fields for farmer review', async () => {
    const blob = new Blob(['report'], { type: 'application/pdf' })
    supabaseMocks.download.mockResolvedValue({ data: blob, error: null })
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        values: { nitrogen: 90, phosphorus: 42, potassium: 43, ph: 6.5 },
        missing: [],
      }),
    } as Response)
    render(
      <CropRecommendation
        farm={{ ...farm, soil_report_path: 'user-1/farm-1/report.pdf' }}
        onBack={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Nitrogen (N)')).toHaveProperty('value', '90')
    })
    expect(screen.getByRole('status').textContent).toContain('Check each value')
    expect(supabaseMocks.download).toHaveBeenCalledWith('user-1/farm-1/report.pdf')
  })

  it('extracts and fills soil values after a PDF is uploaded', async () => {
    const user = userEvent.setup()
    const pdf = new File(['pdf bytes'], 'soil-test.pdf', { type: 'application/pdf' })
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        values: { nitrogen: 90, phosphorus: 42, potassium: 43, ph: 6.5 },
        missing: [],
      }),
    } as Response)
    render(<CropRecommendation farm={farm} onBack={vi.fn()} />)

    await user.upload(screen.getByLabelText('Upload a soil report'), pdf)

    await waitFor(() => {
      expect(screen.getByLabelText('Nitrogen (N)')).toHaveProperty('value', '90')
      expect(screen.getByLabelText('Phosphorus (P)')).toHaveProperty('value', '42')
      expect(screen.getByLabelText('Potassium (K)')).toHaveProperty('value', '43')
      expect(screen.getByLabelText('Soil pH')).toHaveProperty('value', '6.5')
    })
    expect(screen.getByRole('status').textContent).toContain('Values extracted')
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      'http://localhost:8000/extract-soil-report',
      expect.objectContaining({
        method: 'POST',
        body: expect.any(FormData),
      })
    )
  })

  it('shows service errors instead of presenting fallback suggestions', async () => {
    const user = userEvent.setup()
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ detail: 'Rainfall is outside this model range.' }),
    } as Response)
    render(<CropRecommendation farm={farm} onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Nitrogen (N)'), { target: { value: '90' } })
    fireEvent.change(screen.getByLabelText('Phosphorus (P)'), { target: { value: '42' } })
    fireEvent.change(screen.getByLabelText('Potassium (K)'), { target: { value: '43' } })
    fireEvent.change(screen.getByLabelText('Soil pH'), { target: { value: '6.5' } })

    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Rainfall is outside this model range.'
    )
    expect(screen.queryByRole('heading', { name: 'Suggested crops' })).toBeNull()
  })

  it('explains when there are no eligible regional yield records', async () => {
    const user = userEvent.setup()
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        recommendations: [],
        season: 'Kharif',
        model_warning: 'Soil values are not used to rank the regional shortlist.',
        farm: {
          farm_name: 'Farm 1',
          state: 'Maharashtra',
          district: 'Pune',
          village: 'Pune',
          farm_acres: 2.5,
          soil_type: 'Black soil',
          water_sources: ['Borewell'],
          irrigation_method: null,
          crops: 'Cotton',
        },
        district_history: {
          dataset_season: 'Kharif',
          years: ['2021-2022', '2022-2023'],
          crops: [{ crop: 'Rice', years_reported: 2, latest_year: '2022-2023' }],
        },
        climate: null,
        forecast: {
          available: false,
          message: 'Forecast unavailable.',
          source: 'Open-Meteo',
          days: [],
        },
        market_outlook: {
          available: false,
          message: 'Market feed not configured.',
          source: 'data.gov.in Agmarknet',
          crops: [],
        },
        notice: 'Treat this as a suggestion.',
      }),
    } as Response)
    render(<CropRecommendation farm={farm} onBack={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))

    expect(await screen.findByText(
      /No eligible crops with enough recent district yield records/
    )).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('not used to rank')
    expect(screen.getByText(/Reported crops in Pune/)).toBeTruthy()
    expect(screen.getByText(/Rice · reported in 2/)).toBeTruthy()
  })

  it('saves actual planting data with farm and soil snapshots', async () => {
    const user = userEvent.setup()
    render(<CropRecommendation farm={farm} onBack={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('Nitrogen (N)'), { target: { value: '90' } })
    fireEvent.change(screen.getByLabelText('Phosphorus (P)'), { target: { value: '42' } })
    fireEvent.change(screen.getByLabelText('Potassium (K)'), { target: { value: '43' } })
    fireEvent.change(screen.getByLabelText('Soil pH'), { target: { value: '6.5' } })
    await user.click(screen.getByRole('button', { name: 'Get crop suggestions' }))

    await user.click(await screen.findByRole('button', { name: 'Save crop cycle' }))

    expect(await screen.findByText(/Crop cycle recorded/)).toBeTruthy()
    expect(supabaseMocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        farm_id: 'farm-1',
        user_id: 'user-1',
        crop_name: 'rice',
        soil_n: 90,
        soil_p: 42,
        soil_k: 43,
        soil_ph: 6.5,
        soil_type: 'Black soil',
        water_sources: ['Borewell'],
        district: 'Pune',
      })
    )
  })
})
