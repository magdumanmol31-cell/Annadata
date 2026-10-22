import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { Farm } from './App'
import { supabase } from './lib/supabase'
import type {
  CropRecommendationRequest,
  CropRecommendationResult,
  CropSeason,
} from './lib/cropRecommendations'

type Season = CropSeason
type SoilValues = {
  nitrogen: string
  phosphorus: string
  potassium: string
  ph: string
}
type ApiError = {
  detail?: string
}

const emptySoilValues: SoilValues = {
  nitrogen: '',
  phosphorus: '',
  potassium: '',
  ph: '',
}
const allowedReportTypes = ['application/pdf', 'image/jpeg', 'image/png']
const maxReportBytes = 10 * 1024 * 1024

function currentSeason(): Season {
  const month = new Date().getMonth() + 1
  if (month >= 6 && month <= 10) return 'Kharif'
  if (month === 11 || month === 12 || month <= 3) return 'Rabi'
  return 'Zaid'
}

function optionalSoilNumber(value: string): number | null {
  return value.trim() ? Number(value) : null
}

function apiBaseUrl(): string {
  const url = import.meta.env.VITE_CROP_API_URL?.trim().replace(/\/+$/, '')
  if (!url) {
    throw new Error(
      'Crop recommendations are not configured. Set VITE_CROP_API_URL and restart the frontend.'
    )
  }
  return url
}

async function accessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session?.access_token) {
    throw new Error('Your session has expired. Sign in again to continue.')
  }
  return data.session.access_token
}

async function apiError(response: Response): Promise<string> {
  const body = await response.json() as ApiError
  return body.detail || `The recommendation service returned an error (${response.status}).`
}

export default function CropRecommendation({
  farm,
  onBack,
  initialRequest,
  onResults,
}: {
  farm: Farm
  onBack: () => void
  initialRequest?: CropRecommendationRequest | null
  onResults?: (
    result: CropRecommendationResult,
    request: CropRecommendationRequest,
  ) => void
}) {
  const [season, setSeason] = useState<Season>(initialRequest?.season ?? currentSeason())
  const [soilValues, setSoilValues] = useState<SoilValues>(() => initialRequest ? {
    nitrogen: initialRequest.nitrogen?.toString() ?? '',
    phosphorus: initialRequest.phosphorus?.toString() ?? '',
    potassium: initialRequest.potassium?.toString() ?? '',
    ph: initialRequest.ph?.toString() ?? '',
  } : emptySoilValues)
  const [extracting, setExtracting] = useState(false)
  const [recommending, setRecommending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<CropRecommendationResult | null>(null)
  const [cropToRecord, setCropToRecord] = useState('')
  const [plantedOn, setPlantedOn] = useState(() => {
    const today = new Date()
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  })
  const [harvestedOn, setHarvestedOn] = useState('')
  const [yieldAmount, setYieldAmount] = useState('')
  const [yieldUnit, setYieldUnit] = useState('quintal')
  const [savingCropTrial, setSavingCropTrial] = useState(false)
  const [cropTrialMessage, setCropTrialMessage] = useState('')
  const [cropTrialError, setCropTrialError] = useState('')
  const extractionRequestId = useRef(0)

  async function extractReport(
    report: Blob,
    filename: string,
    requestId = ++extractionRequestId.current
  ) {
    setError('')
    setMessage('')
    setResult(null)
    setExtracting(true)
    try {
      const token = await accessToken()
      const formData = new FormData()
      formData.append('report', report, filename)
      const response = await fetch(`${apiBaseUrl()}/extract-soil-report`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      if (!response.ok) throw new Error(await apiError(response))

      const payload = await response.json() as {
        values: Partial<Record<keyof SoilValues, number | null>>
        missing: string[]
      }
      if (requestId !== extractionRequestId.current) return
      setSoilValues({
        nitrogen: payload.values.nitrogen?.toString() ?? '',
        phosphorus: payload.values.phosphorus?.toString() ?? '',
        potassium: payload.values.potassium?.toString() ?? '',
        ph: payload.values.ph?.toString() ?? '',
      })
      setMessage(
        payload.missing.length
          ? `Check the report values and enter the missing fields: ${payload.missing.join(', ')}.`
          : 'Values extracted. Check each value against your soil report before continuing.'
      )
    } catch (extractError) {
      if (requestId !== extractionRequestId.current) return
      setError(
        extractError instanceof Error
          ? extractError.message
          : 'Could not read the soil report. Enter the values manually.'
      )
    } finally {
      if (requestId === extractionRequestId.current) setExtracting(false)
    }
  }

  function updateSoilValue(field: keyof SoilValues, value: string) {
    setSoilValues((values) => ({ ...values, [field]: value }))
    setResult(null)
  }

  const extractSavedReport = useCallback(async () => {
    if (!farm.soil_report_path) return
    const requestId = ++extractionRequestId.current
    setError('')
    setMessage('')
    setResult(null)
    setExtracting(true)
    try {
      const { data, error: downloadError } = await supabase.storage
        .from('soil-reports')
        .download(farm.soil_report_path)
      if (downloadError) throw downloadError
      if (!data) throw new Error('The saved soil report could not be downloaded.')
      const filename = farm.soil_report_path.split('/').pop() || 'soil-report.pdf'
      const token = await accessToken()
      const formData = new FormData()
      formData.append('report', data, filename)
      const response = await fetch(`${apiBaseUrl()}/extract-soil-report`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      if (!response.ok) throw new Error(await apiError(response))
      const payload = await response.json() as {
        values: Partial<Record<keyof SoilValues, number | null>>
        missing: string[]
      }
      if (requestId !== extractionRequestId.current) return
      setSoilValues({
        nitrogen: payload.values.nitrogen?.toString() ?? '',
        phosphorus: payload.values.phosphorus?.toString() ?? '',
        potassium: payload.values.potassium?.toString() ?? '',
        ph: payload.values.ph?.toString() ?? '',
      })
      setMessage(
        payload.missing.length
          ? `Check the report values and enter the missing fields: ${payload.missing.join(', ')}.`
          : 'Values extracted. Check each value against your soil report before continuing.'
      )
    } catch (downloadError) {
      if (requestId !== extractionRequestId.current) return
      setError(
        downloadError instanceof Error
          ? `Could not load the saved soil report: ${downloadError.message}`
          : 'Could not load the saved soil report. Enter the values manually.'
      )
    } finally {
      if (requestId === extractionRequestId.current) setExtracting(false)
    }
  }, [farm.soil_report_path])

  useEffect(() => {
    let active = true
    if (farm.soil_report_path) {
      queueMicrotask(() => {
        if (active) void extractSavedReport()
      })
    }
    return () => {
      active = false
    }
  }, [extractSavedReport, farm.soil_report_path])

  async function handleReportChange(event: ChangeEvent<HTMLInputElement>) {
    const report = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!report) return
    if (!allowedReportTypes.includes(report.type)) {
      setError('Choose a PDF, JPG, or PNG soil report.')
      return
    }
    if (report.size > maxReportBytes) {
      setError('The soil report must be 10 MB or smaller.')
      return
    }
    await extractReport(report, report.name)
  }

  async function submitRecommendation() {
    setError('')
    setMessage('')
    setResult(null)
    const numbers = {
      nitrogen: optionalSoilNumber(soilValues.nitrogen),
      phosphorus: optionalSoilNumber(soilValues.phosphorus),
      potassium: optionalSoilNumber(soilValues.potassium),
      ph: optionalSoilNumber(soilValues.ph),
    }
    if (Object.values(numbers).some((value) => (
      value !== null && !Number.isFinite(value)
    ))) {
      setError('Check the entered soil values or leave any unknown value blank.')
      return
    }

    setRecommending(true)
    const request: CropRecommendationRequest = {
      farm_id: farm.id,
      season,
      ...numbers,
    }
    try {
      const token = await accessToken()
      const response = await fetch(`${apiBaseUrl()}/recommend`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          farm_id: farm.id,
          season,
          ...numbers,
        }),
      })
      if (!response.ok) throw new Error(await apiError(response))
      const recommendationResult = await response.json() as CropRecommendationResult
      setResult(recommendationResult)
      setCropToRecord(recommendationResult.recommendations[0]?.crop ?? '')
      setCropTrialMessage('')
      setCropTrialError('')
      onResults?.(recommendationResult, request)
    } catch (recommendationError) {
      setError(
        recommendationError instanceof Error
          ? recommendationError.message
          : 'Could not create crop suggestions. Please try again.'
      )
    } finally {
      setRecommending(false)
    }
  }

  async function saveCropTrial() {
    setCropTrialError('')
    setCropTrialMessage('')
    const normalizedCrop = cropToRecord.trim()
    if (!normalizedCrop) {
      setCropTrialError('Enter the crop you actually planted.')
      return
    }
    if (!plantedOn || (harvestedOn && harvestedOn < plantedOn)) {
      setCropTrialError('Harvest date must be on or after the planting date.')
      return
    }
    const parsedYield = yieldAmount.trim() === '' ? null : Number(yieldAmount)
    if (parsedYield !== null && (!Number.isFinite(parsedYield) || parsedYield < 0)) {
      setCropTrialError('Enter a valid non-negative harvest amount.')
      return
    }
    if (parsedYield !== null && !harvestedOn) {
      setCropTrialError('Add the harvest date when entering a yield.')
      return
    }

    setSavingCropTrial(true)
    try {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const userId = data.session?.user.id
      if (!userId) throw new Error('Sign in again to record your crop outcome.')
      if (!result) throw new Error('Request crop suggestions before recording a trial.')

      const { error: insertError } = await supabase.from('farm_crop_trials').insert({
        farm_id: farm.id,
        user_id: userId,
        crop_name: normalizedCrop,
        season,
        planted_on: plantedOn,
        harvested_on: harvestedOn || null,
        yield_amount: parsedYield,
        yield_unit: parsedYield === null ? null : yieldUnit,
        soil_n: optionalSoilNumber(soilValues.nitrogen),
        soil_p: optionalSoilNumber(soilValues.phosphorus),
        soil_k: optionalSoilNumber(soilValues.potassium),
        soil_ph: optionalSoilNumber(soilValues.ph),
        soil_type: farm.soil_type,
        water_sources: farm.water_sources,
        irrigation_method: farm.irrigation_method,
        farm_acres: farm.farm_acres,
        village: farm.village,
        district: farm.district,
        state: farm.state,
        historical_temperature: result.climate?.temperature ?? null,
        historical_humidity: result.climate?.humidity ?? null,
        historical_rainfall: result.climate?.rainfall ?? null,
      })
      if (insertError) throw insertError
      setCropTrialMessage(
        'Crop cycle recorded. Adding more farm outcomes will help evaluate future model improvements.'
      )
      setHarvestedOn('')
      setYieldAmount('')
    } catch (saveError) {
      setCropTrialError(
        saveError instanceof Error
          ? `Could not save this crop cycle: ${saveError.message}`
          : 'Could not save this crop cycle. Please try again.'
      )
    } finally {
      setSavingCropTrial(false)
    }
  }

  return (
    <main className="farmer-expense-page crop-recommendation-page" aria-label="Crop recommendation page">
      <header className="farmer-expense-page-heading">
        <button className="farmer-expense-back" type="button" onClick={onBack}>
          <span aria-hidden="true">←</span>
          Back to dashboard
        </button>
        <p className="eyebrow">FARM MANAGEMENT · REGIONAL CROP HISTORY</p>
        <h1>Crop recommendations</h1>
        <p>
          Suggestions for {farm.farm_name} · {farm.village}, {farm.district}.
          Recommendations use recent district crop-yield records for the selected season.
        </p>
        <p className="crop-profile-summary">
          Using this farm’s saved profile: {farm.soil_type} ·{' '}
          {farm.water_sources.join(', ')} · {farm.farm_acres} acres
          {farm.irrigation_method ? ` · ${farm.irrigation_method} irrigation` : ''}.
          {farm.soil_report_path
            ? ' Reading the saved soil report so you can review its optional NPK/pH values.'
            : ' Soil values are optional and do not affect the regional crop ranking.'}
        </p>
      </header>

      <section className="crop-recommendation-card" aria-labelledby="crop-soil-title">
        <h2 id="crop-soil-title">Soil test values</h2>
        <p>
          Optional: review or enter values from your soil test. They are saved
          with a crop trial for future evaluation, but are not used to rank the
          regional crop shortlist. Do not change lab values to fit a model.
          Reports are supported up to 10 MB (PDF, JPG, or PNG).
        </p>

        <div className="crop-report-actions">
          {farm.soil_report_path && (
            <button type="button" onClick={extractSavedReport} disabled={extracting}>
              {extracting ? 'Reading report…' : 'Read saved soil report'}
            </button>
          )}
          <label className="crop-report-upload">
            Upload a soil report
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={(event) => void handleReportChange(event)}
              disabled={extracting}
            />
          </label>
        </div>

        <div className="crop-soil-grid">
          <label>
            Nitrogen (N)
            <input
              type="number"
              min="0"
              max="1000"
              step="any"
              value={soilValues.nitrogen}
              onChange={(event) => updateSoilValue('nitrogen', event.target.value)}
            />
          </label>
          <label>
            Phosphorus (P)
            <input
              type="number"
              min="0"
              max="1000"
              step="any"
              value={soilValues.phosphorus}
              onChange={(event) => updateSoilValue('phosphorus', event.target.value)}
            />
          </label>
          <label>
            Potassium (K)
            <input
              type="number"
              min="0"
              max="1000"
              step="any"
              value={soilValues.potassium}
              onChange={(event) => updateSoilValue('potassium', event.target.value)}
            />
          </label>
          <label>
            Soil pH
            <input
              type="number"
              min="0"
              max="14"
              step="any"
              value={soilValues.ph}
              onChange={(event) => updateSoilValue('ph', event.target.value)}
            />
          </label>
          <p className="crop-input-guidance">
            You can get district-history recommendations without entering soil
            values. Add measured values only if you want them saved with the
            trial record.
          </p>
        </div>

        <label className="crop-season-field">
          Planting season *
          <select
            value={season}
            onChange={(event) => {
              setSeason(event.target.value as Season)
              setResult(null)
            }}
          >
            <option value="Kharif">Kharif (June–October)</option>
            <option value="Rabi">Rabi (November–March)</option>
            <option value="Zaid">Zaid (April–May)</option>
          </select>
        </label>

        {message && <p className="crop-recommendation-message" role="status">{message}</p>}
        {error && <p className="crop-recommendation-error" role="alert">{error}</p>}

        <button
          className="crop-recommendation-submit"
          type="button"
          onClick={() => void submitRecommendation()}
          disabled={recommending || extracting}
        >
          {recommending ? 'Finding suggestions…' : 'Get crop suggestions'}
        </button>
      </section>

      {result && (
        <section className="crop-results" aria-labelledby="crop-results-title" aria-live="polite">
          <p className="farmer-dashboard-content-eyebrow">
            {result.season} SEASON · {result.climate?.location ?? result.farm.district}
          </p>
          <h2 id="crop-results-title">Suggested crops</h2>
          <p className="crop-climate-summary">
            Regional history for {result.farm.district}, {result.farm.state} and the
            selected season determines this shortlist.
          </p>
          {result.model_warning && (
            <p className="crop-recommendation-message" role="status">{result.model_warning}</p>
          )}
          {result.recommendations.length ? (
            <ol>
              {result.recommendations.map((recommendation) => (
                <li key={recommendation.crop}>
                  <strong>{recommendation.crop}</strong>
                  <span>
                    {recommendation.also_reported_locally ? ' · Grown in this district' : ''}
                  </span>
                  {recommendation.weather_risk && (
                    <span>
                      Near-term weather risk: {recommendation.weather_risk.level}
                      {recommendation.weather_risk.risk_score !== null
                        ? ` (${recommendation.weather_risk.risk_score}/100)`
                        : ''}
                    </span>
                  )}
                  {recommendation.yield_estimate?.available && (
                    <span>
                      Historical district median, not a farm prediction:{' '}
                      {recommendation.yield_estimate.value_tonnes_per_hectare} tonnes/hectare;
                      {' '}{recommendation.yield_estimate.observed_years?.length ?? 0} seasons.
                    </span>
                  )}
                  {recommendation.price_forecast?.available === false && (
                    <span>No future harvest price forecast is available.</span>
                  )}
                  {recommendation.profitability?.available === false && (
                    <span>Net return is unavailable without future prices and cost data.</span>
                  )}
                  {recommendation.explanations?.map((explanation) => (
                    <span key={explanation}>{explanation}</span>
                  ))}
                </li>
              ))}
            </ol>
          ) : (
            <p className="crop-climate-summary">
              No eligible crops with enough recent district yield records are available
              for this season. Check that the farm location and water-access details are
              correct, or consult a local agricultural expert.
            </p>
          )}
          {result.decision?.provisional && (
            <p className="crop-climate-summary" role="status">
              {result.decision.message}{' '}
              {result.decision.provisional_reasons?.join(' ')}
            </p>
          )}
          <div className="crop-district-history">
            <h3>Reported crops in {result.farm.district}</h3>
            {result.district_history.years.length ? (
              <>
                <p>
                  {result.district_history.dataset_season} records from{' '}
                  {result.district_history.years[0]} to{' '}
                  {result.district_history.years[result.district_history.years.length - 1]}.
                  These are historical production records, not farm-specific yield results.
                </p>
                <ul>
                  {result.district_history.crops.map((crop) => (
                    <li key={crop.crop}>
                      {crop.crop} · reported in {crop.years_reported} of the last{' '}
                      {result.district_history.years.length} available crop-years
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                No matching {result.season} production records were found for this
                district in the dataset.
              </p>
            )}
          </div>
          <div className="crop-district-history crop-outlook-panel">
            <h3>Near-term weather outlook</h3>
            {result.forecast.available ? (
              <>
                <p>
                  {result.forecast.location}: {result.forecast.days.length}-day
                  forecast from {result.forecast.days[0]?.date} to{' '}
                  {result.forecast.days[result.forecast.days.length - 1]?.date}.
                  Average highs/lows {result.forecast.average_high?.toFixed(1)}°C/
                  {result.forecast.average_low?.toFixed(1)}°C;{' '}
                  {result.forecast.total_rainfall?.toFixed(1)} mm total rainfall
                  across {result.forecast.rainy_days} rainy days.
                </p>
                <p>This short-range forecast is not a full-season prediction and does not determine the regional crop ranking.</p>
              </>
            ) : (
              <p>{result.forecast.message}</p>
            )}
          </div>
          <div className="crop-district-history crop-outlook-panel">
            <h3>Mandi price trends · observed, not forecast</h3>
            {result.market_outlook.available ? (
              <>
                <p>
                  District-average modal prices from the latest seven observed
                  arrival dates compared with the preceding seven observed dates.
                  This is historical context, not a future-price prediction.
                </p>
                <ul>
                  {result.market_outlook.crops.map((item) => (
                    <li key={item.crop}>
                      {item.crop}: ₹{item.latest_district_average_price.toLocaleString('en-IN')}
                      per quintal average on {item.latest_date}
                      {item.change_percent === null
                        ? ' · not enough prior data to calculate a trend'
                        : ` · ${item.change_percent > 0 ? '+' : ''}${item.change_percent}% recent trend`}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{result.market_outlook.message}</p>
            )}
          </div>
          <div className="crop-district-history crop-outcome-panel">
            <h3>Record what you plant</h3>
            <p>
              Save the crop actually planted and, when available, its harvest.
              This creates farm-linked evidence for future evaluation; it does
              not change this regional historical shortlist.
            </p>
            <div className="crop-outcome-grid">
              <label>
                Crop planted
                <input
                  list="crop-trial-suggestions"
                  value={cropToRecord}
                  onChange={(event) => setCropToRecord(event.target.value)}
                  maxLength={100}
                  required
                />
                <datalist id="crop-trial-suggestions">
                  {result.recommendations.map((item) => (
                    <option key={item.crop} value={item.crop} />
                  ))}
                </datalist>
              </label>
              <label>
                Planting date
                <input
                  type="date"
                  value={plantedOn}
                  onChange={(event) => setPlantedOn(event.target.value)}
                  required
                />
              </label>
              <label>
                Harvest date (optional)
                <input
                  type="date"
                  value={harvestedOn}
                  min={plantedOn}
                  onChange={(event) => setHarvestedOn(event.target.value)}
                />
              </label>
              <label>
                Harvest amount (optional)
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={yieldAmount}
                  onChange={(event) => setYieldAmount(event.target.value)}
                />
              </label>
              <label>
                Yield unit
                <select
                  value={yieldUnit}
                  onChange={(event) => setYieldUnit(event.target.value)}
                  disabled={!yieldAmount}
                >
                  <option value="kg">kg</option>
                  <option value="quintal">quintal</option>
                  <option value="tonne">tonne</option>
                </select>
              </label>
            </div>
            {cropTrialMessage && (
              <p className="crop-recommendation-message" role="status">{cropTrialMessage}</p>
            )}
            {cropTrialError && (
              <p className="crop-recommendation-error" role="alert">{cropTrialError}</p>
            )}
            <button
              className="crop-recommendation-submit"
              type="button"
              onClick={() => void saveCropTrial()}
              disabled={savingCropTrial}
            >
              {savingCropTrial ? 'Saving crop cycle…' : 'Save crop cycle'}
            </button>
          </div>
          <p className="crop-recommendation-notice">{result.notice}</p>
          <p className="crop-data-attribution">
            Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
            {' '}Mandi data by <a href="https://data.gov.in/" target="_blank" rel="noreferrer">data.gov.in Agmarknet</a>.
          </p>
        </section>
      )}
    </main>
  )
}
