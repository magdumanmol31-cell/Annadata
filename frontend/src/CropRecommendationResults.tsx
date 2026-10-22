import { useCallback, useEffect, useState } from 'react'
import type { Farm } from './App'
import {
  requestCropRecommendations,
} from './lib/cropRecommendations'
import type {
  CropRecommendationRequest,
  CropRecommendationResult,
} from './lib/cropRecommendations'
import { supabase } from './lib/supabase'

const cropDescriptions: Record<string, string> = {
  apple: 'A temperate fruit crop grown for its fresh fruit.',
  banana: 'A tropical fruit crop that produces bunches of soft, energy-rich fruit.',
  blackgram: 'A pulse crop also known as urad, commonly used in dals and batters.',
  chickpea: 'A pulse crop also known as gram or chana, valued for its protein-rich seeds.',
  coconut: 'A perennial palm crop used for food, oil, and coir.',
  coffee: 'A perennial plantation crop grown for its roasted seeds.',
  cotton: 'A fibre crop grown for textile lint and cottonseed.',
  grapes: 'A fruit crop grown for fresh eating, drying, and processing.',
  jute: 'A fibre crop used to make sacks, cordage, and other natural-fibre products.',
  kidneybeans: 'A pulse crop producing kidney-shaped beans for food.',
  lentil: 'A cool-season pulse crop with small, protein-rich seeds.',
  maize: 'A cereal crop used for food, animal feed, and processing.',
  mango: 'A tropical fruit crop grown for fresh fruit and processing.',
  mothbeans: 'A drought-tolerant pulse crop also known as moth bean or matki.',
  muskmelon: 'A warm-season fruit crop producing sweet melons.',
  mungbean: 'A short-duration pulse crop also known as green gram or moong.',
  orange: 'A citrus fruit crop grown for fresh fruit and juice.',
  papaya: 'A tropical fruit crop that can produce fruit through much of the year.',
  pigeonpeas: 'A pulse crop also known as tur or arhar, used as a food grain.',
  pomegranate: 'A fruit crop grown for its seed-filled fruit and juice.',
  rice: 'A cereal crop grown for its edible grain, commonly called paddy before milling.',
  bajra: 'A drought-tolerant millet, also known as pearl millet.',
  groundnut: 'An oilseed and pulse crop grown for edible kernels and oil.',
  jowar: 'A drought-tolerant cereal, also known as sorghum.',
  ragi: 'A nutritious millet, also known as finger millet.',
  soyabean: 'An oilseed and pulse crop grown for protein-rich beans and oil.',
  soybean: 'An oilseed and pulse crop grown for protein-rich beans and oil.',
  sugarcane: 'A tall tropical grass grown for sugar and other products.',
  wheat: 'A cool-season cereal grown for flour and other foods.',
  watermelon: 'A warm-season fruit crop producing large, water-rich melons.',
}

const cropNames: Record<string, string> = {
  blackgram: 'Black gram',
  chickpea: 'Chickpea',
  kidneybeans: 'Kidney beans',
  mothbeans: 'Moth bean',
  mungbean: 'Mung bean',
  pigeonpeas: 'Pigeon pea',
}

function displayCropName(crop: string): string {
  return cropNames[crop] ?? crop.charAt(0).toUpperCase() + crop.slice(1)
}

function cropDescription(crop: string): string {
  return cropDescriptions[crop.toLowerCase()]
    ?? 'A crop reported in historical district production data; confirm local suitability before planting.'
}

export default function CropRecommendationResults({
  farm,
  request,
  initialResult,
  onBack,
}: {
  farm: Farm
  request: CropRecommendationRequest | null
  initialResult: CropRecommendationResult | null
  onBack: () => void
}) {
  const [result, setResult] = useState(initialResult)
  const [loading, setLoading] = useState(!initialResult)
  const [error, setError] = useState('')
  const [cropToRecord, setCropToRecord] = useState(
    initialResult?.recommendations[0]?.crop ?? ''
  )
  const [plantedOn, setPlantedOn] = useState(() => new Date().toISOString().slice(0, 10))
  const [harvestedOn, setHarvestedOn] = useState('')
  const [yieldAmount, setYieldAmount] = useState('')
  const [yieldUnit, setYieldUnit] = useState('quintal')
  const [savingTrial, setSavingTrial] = useState(false)
  const [trialMessage, setTrialMessage] = useState('')
  const [trialError, setTrialError] = useState('')

  const loadRecommendations = useCallback(async () => {
    if (!request) {
      setError('Recommendation request details are unavailable. Return to the form and submit again.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await requestCropRecommendations(request)
      setResult(response)
      setCropToRecord(response.recommendations[0]?.crop ?? '')
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Could not load crop recommendations. Please try again.'
      )
    } finally {
      setLoading(false)
    }
  }, [request])

  useEffect(() => {
    if (initialResult) return
    let active = true
    queueMicrotask(() => {
      if (active) void loadRecommendations()
    })
    return () => {
      active = false
    }
  }, [initialResult, loadRecommendations])

  async function saveCropTrial() {
    setTrialError('')
    setTrialMessage('')
    const normalizedCrop = cropToRecord.trim()
    if (!normalizedCrop) {
      setTrialError('Enter the crop you actually planted.')
      return
    }
    if (!plantedOn || (harvestedOn && harvestedOn < plantedOn)) {
      setTrialError('Harvest date must be on or after the planting date.')
      return
    }
    const parsedYield = yieldAmount.trim() === '' ? null : Number(yieldAmount)
    if (parsedYield !== null && (!Number.isFinite(parsedYield) || parsedYield < 0)) {
      setTrialError('Enter a valid non-negative harvest amount.')
      return
    }
    if (parsedYield !== null && !harvestedOn) {
      setTrialError('Add the harvest date when entering a yield.')
      return
    }
    if (!request || !result) {
      setTrialError('Request crop suggestions before recording a trial.')
      return
    }

    setSavingTrial(true)
    try {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const userId = data.session?.user.id
      if (!userId) throw new Error('Sign in again to record your crop outcome.')
      const { error: insertError } = await supabase.from('farm_crop_trials').insert({
        farm_id: farm.id,
        user_id: userId,
        crop_name: normalizedCrop,
        season: request.season,
        planted_on: plantedOn,
        harvested_on: harvestedOn || null,
        yield_amount: parsedYield,
        yield_unit: parsedYield === null ? null : yieldUnit,
        soil_n: request.nitrogen,
        soil_p: request.phosphorus,
        soil_k: request.potassium,
        soil_ph: request.ph,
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
      setTrialMessage('Crop cycle recorded. This outcome does not change this regional historical shortlist.')
      setHarvestedOn('')
      setYieldAmount('')
    } catch (saveError) {
      setTrialError(
        saveError instanceof Error
          ? `Could not save this crop cycle: ${saveError.message}`
          : 'Could not save this crop cycle. Please try again.'
      )
    } finally {
      setSavingTrial(false)
    }
  }

  return (
    <main className="farmer-expense-page crop-recommendation-page crop-results-page" aria-label="Crop recommendation results page">
      <header className="farmer-expense-page-heading">
        <button className="farmer-expense-back" type="button" onClick={onBack}>
          <span aria-hidden="true">←</span>
          Back to crop recommendation form
        </button>
        <p className="eyebrow">YOUR FARM · {farm.village}, {farm.district}</p>
        <h1>Recommended crops</h1>
        <p>A shortlist from recent district crop-yield history for your selected season.</p>
      </header>

      {loading && (
        <p className="farm-weather-message" role="status">
          {result ? 'Refreshing crop recommendations…' : 'Loading crop recommendations…'}
        </p>
      )}
      {error && (
        <section className="crop-recommendation-card" aria-label="Recommendation error">
          <p className="crop-recommendation-error" role="alert">{error}</p>
          <button
            className="crop-recommendation-submit"
            type="button"
            onClick={() => void loadRecommendations()}
            disabled={loading || !request}
          >
            Retry
          </button>
        </section>
      )}

      {result && (
        <section className="crop-results" aria-labelledby="crop-results-title" aria-live="polite" aria-busy={loading}>
          <div className="crop-results-heading">
            <div>
              <p className="farmer-dashboard-content-eyebrow">
                {result.season} SEASON · {result.farm.district}, {result.farm.state}
              </p>
              <h2 id="crop-results-title">Your shortlist</h2>
            </div>
            <span className="crop-season-badge">{result.season}</span>
          </div>
          <p className="crop-results-intro">
            Ranked by median reported yield in recent {result.season.toLowerCase()}
            {' '}{result.farm.district} crop records. This is regional history,
            not a prediction for your field.
          </p>
          {result.model_warning && (
            <p className="crop-recommendation-message" role="status">{result.model_warning}</p>
          )}

          {result.recommendations.length ? (
            <ol className="crop-recommendation-list">
              {result.recommendations.slice(0, 3).map((recommendation, index) => (
                <li className="crop-recommendation-item" key={recommendation.crop}>
                  <div className="crop-recommendation-item-heading">
                    <span className="crop-rank">Option {index + 1}</span>
                    {recommendation.also_reported_locally && (
                      <span className="crop-local-badge">Grown in this district</span>
                    )}
                  </div>
                  <h3>{displayCropName(recommendation.crop)}</h3>
                  <p className="crop-description">{cropDescription(recommendation.crop)}</p>
                  <dl className="crop-card-facts">
                    <div>
                      <dt>Season</dt>
                      <dd>{result.season}</dd>
                    </div>
                    <div>
                      <dt>Water need</dt>
                      <dd>
                        {recommendation.water_compatibility.demand_category === 'unknown'
                          ? 'Not assessed'
                          : `${displayCropName(recommendation.water_compatibility.demand_category)} demand`}
                      </dd>
                    </div>
                    {recommendation.yield_estimate.available && (
                      <div>
                        <dt>Past district yield</dt>
                        <dd>
                          {recommendation.yield_estimate.value_tonnes_per_hectare}
                          {' '}tonnes/hectare
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Weather check</dt>
                      <dd>
                        {recommendation.weather_risk.available
                          ? `${recommendation.weather_risk.level} short-range risk`
                          : 'Not available'}
                      </dd>
                    </div>
                  </dl>
                  {recommendation.yield_estimate.available && (
                    <p className="crop-card-note">
                      Median reported across {recommendation.yield_estimate.observed_years?.length ?? 0}
                      {' '}crop-years ({recommendation.yield_estimate.observed_years?.join(', ')}).
                      {' '}{recommendation.yield_estimate.limitation}
                      {recommendation.yield_estimate.source
                        ? ` Source: ${recommendation.yield_estimate.source}.`
                        : ''}
                    </p>
                  )}
                  {recommendation.weather_risk.available ? (
                    <p className="crop-card-note">
                      {recommendation.weather_risk.message}
                    </p>
                  ) : (
                    <p className="crop-card-note">
                      Check local weather and seasonal water availability before planting.
                    </p>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="crop-results-empty">
              No crops have enough recent district yield records for this season,
              or every listed crop was excluded because water access is not recorded.
              Soil test values do not determine this regional shortlist.
            </p>
          )}

          <p className="crop-results-disclaimer">
            These are shortlist suggestions, not guaranteed yield or profit
            predictions. Soil texture and seasonal water quantity are not
            included in the regional production data; confirm your choice with a local agriculture
            expert.
          </p>

          <details className="crop-outcome-details">
            <summary>Record the crop you actually plant</summary>
            <p>Recording planting and harvest outcomes helps evaluate future recommendations. It does not change this regional historical shortlist.</p>
            <div className="crop-outcome-grid">
              <label>
                Crop planted
                <input list="crop-trial-options" value={cropToRecord} onChange={(event) => setCropToRecord(event.target.value)} />
                <datalist id="crop-trial-options">
                  {result.recommendations.map((item) => <option key={item.crop} value={item.crop} />)}
                </datalist>
              </label>
              <label>Planting date<input type="date" value={plantedOn} onChange={(event) => setPlantedOn(event.target.value)} /></label>
              <label>Harvest date (optional)<input type="date" value={harvestedOn} onChange={(event) => setHarvestedOn(event.target.value)} /></label>
              <label>Harvest amount (optional)<input type="number" min="0" step="any" value={yieldAmount} onChange={(event) => setYieldAmount(event.target.value)} /></label>
              <label>
                Yield unit
                <select value={yieldUnit} onChange={(event) => setYieldUnit(event.target.value)} disabled={!yieldAmount}>
                  <option value="kg">kg</option><option value="quintal">quintal</option><option value="tonne">tonne</option>
                </select>
              </label>
            </div>
            {trialMessage && <p className="crop-recommendation-message" role="status">{trialMessage}</p>}
            {trialError && <p className="crop-recommendation-error" role="alert">{trialError}</p>}
            <button className="crop-recommendation-submit" type="button" onClick={() => void saveCropTrial()} disabled={savingTrial}>
              {savingTrial ? 'Saving crop cycle…' : 'Save crop cycle'}
            </button>
          </details>
        </section>
      )}
    </main>
  )
}
