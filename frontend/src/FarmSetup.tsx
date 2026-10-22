
import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'
import type { Farm } from './App'

type PostOffice = {
  Name: string
  Block: string | null
  District: string
  State: string
}

type PincodeLookupResponse = {
  Status?: string
  Message?: string
  PostOffice?: PostOffice[] | null
}

type SupabaseSaveError = {
  code?: string
  details?: string
  hint?: string
  message?: string
}

function getSaveErrorMessage(error: unknown): string {
  const saveError: SupabaseSaveError =
    error instanceof Error
      ? { message: error.message }
      : typeof error === 'object' && error !== null
        ? error
        : {}
  const message = saveError.message ?? 'Unknown database error.'
  const description = `${message} ${saveError.details ?? ''} ${saveError.hint ?? ''}`
  const diagnostic = [
    saveError.code ? `Code: ${saveError.code}.` : '',
    saveError.details ? `Details: ${saveError.details}` : '',
    saveError.hint ? `Hint: ${saveError.hint}` : '',
  ].filter(Boolean).join(' ')

  if (saveError.code === '23505') {
    return 'A farm with this name already exists. Choose a different farm name.'
  }

  if (
    saveError.code === '42P01' ||
    saveError.code === 'PGRST205' ||
    /farms?.*(does not exist|not found|schema cache)/i.test(description)
  ) {
    return 'The farms table is missing. Apply the multi-farm migration in supabase/migrations, then try saving again.'
  }

  if (
    saveError.code === '42501' ||
    /row-level security|permission denied/i.test(description)
  ) {
    return `Supabase blocked this save. Check the farms table grants and own-farms policy in Supabase. ${message}${diagnostic ? ` ${diagnostic}` : ''}`
  }

  if (saveError.code === 'PGRST204') {
    return 'The farms table is missing one or more required columns. Apply the latest Supabase migration, then try again.'
  }

  return `Could not save your farm details: ${message}${diagnostic ? ` ${diagnostic}` : ''}`
}

const soilTypes = [
  'Black soil',
  'Red soil',
  'Clay',
  'Sandy',
  'Loamy',
  'Other',
  'Not sure',
]

const waterTypes = [
  'Borewell',
  'Open well',
  'Canal',
  'Rainwater',
  'River or pond',
  'Other',
]

export default function FarmSetup({
  onComplete,
  nextFarmNumber,
  onCancel,
  initialFarm,
}: {
  onComplete: (farmId: string) => void
  nextFarmNumber: number
  onCancel?: () => void
  initialFarm?: Farm
}) {
  const [farmName, setFarmName] = useState(initialFarm?.farm_name ?? `Farm ${nextFarmNumber}`)
  const [pincode, setPincode] = useState(initialFarm?.pincode ?? '')
  const [state, setState] = useState(initialFarm?.state ?? '')
  const [district, setDistrict] = useState(initialFarm?.district ?? '')
  const [taluka, setTaluka] = useState(initialFarm?.taluka ?? '')
  const [village, setVillage] = useState(initialFarm?.village ?? '')
  const [postOffices, setPostOffices] = useState<PostOffice[]>([])
  const [selectedPostOffice, setSelectedPostOffice] = useState('')
  const [lookupMessage, setLookupMessage] = useState('')
  const [lookingUpPincode, setLookingUpPincode] = useState(false)
  const [acres, setAcres] = useState(
    initialFarm ? String(initialFarm.farm_acres) : ''
  )
  const [soil, setSoil] = useState(initialFarm?.soil_type ?? '')
  const [water, setWater] = useState<string[]>(initialFarm?.water_sources ?? [])
  const [crops, setCrops] = useState(initialFarm?.crops ?? '')
  const [irrigation, setIrrigation] = useState(initialFarm?.irrigation_method ?? '')
  const [report, setReport] = useState<File | null>(null)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  function applyPostOffice(postOffice: PostOffice) {
    setVillage(postOffice.Name)
    setTaluka(postOffice.Block ?? '')
    setDistrict(postOffice.District)
    setState(postOffice.State)
  }

  async function lookupPincode() {
    const normalizedPincode = pincode.trim()
    setLookupMessage('')
    setPostOffices([])
    setSelectedPostOffice('')

    if (!/^\d{6}$/.test(normalizedPincode)) {
      setLookupMessage('Enter a valid 6-digit Indian PIN code.')
      return
    }

    setLookingUpPincode(true)

    try {
      const response = await fetch(
        `https://api.postalpincode.in/pincode/${normalizedPincode}`
      )
      if (!response.ok) {
        throw new Error('The PIN code lookup service is unavailable. Please try again.')
      }

      const result: PincodeLookupResponse[] = await response.json()
      const postOfficeList = result[0]?.PostOffice
      const validPostOffices = Array.isArray(postOfficeList)
        ? postOfficeList.filter(
            (item) => item.Name && item.District && item.State
          )
        : []

      if (result[0]?.Status !== 'Success' || !validPostOffices.length) {
        throw new Error('No location was found for this PIN code.')
      }

      setPostOffices(validPostOffices)
      setSelectedPostOffice('0')
      applyPostOffice(validPostOffices[0])
      setLookupMessage(
        validPostOffices.length > 1
          ? 'Location found. Select the correct post office below.'
          : 'Location found and filled in.'
      )
    } catch (error) {
      setLookupMessage(
        error instanceof Error
          ? error.message
          : 'Could not look up this PIN code. Please try again.'
      )
    } finally {
      setLookingUpPincode(false)
    }
  }

  function toggleWater(value: string) {
    setWater(current =>
      current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value]
    )
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMessage('')

    if (!farmName.trim()) {
      setMessage('Enter a name for this farm.')
      return
    }

    if (!water.length) {
      setMessage('Please select at least one water source.')
      return
    }

    if (report) {
      const allowedTypes = [
        'application/pdf',
        'image/jpeg',
        'image/png',
      ]

      if (!allowedTypes.includes(report.type)) {
        setMessage('Choose a PDF, JPG, or PNG report.')
        return
      }

      if (report.size > 10 * 1024 * 1024) {
        setMessage('The report must be smaller than 10 MB.')
        return
      }
    }

    setLoading(true)

    try {
      const { data: { user }, error: userError } =
        await supabase.auth.getUser()

      if (userError) throw userError
      if (!user) {
        throw new Error('Your session has expired. Please log in again before saving.')
      }

      const farmValues = {
          user_id: user.id,
          farm_name: farmName.trim(),
          pincode: pincode.trim() || null,
          state,
          district,
          taluka: taluka || null,
          village,
          farm_acres: Number(acres),
          soil_type: soil,
          water_sources: water,
          crops: crops || null,
          irrigation_method: irrigation || null,
          soil_report_path: initialFarm?.soil_report_path ?? null,
          updated_at: new Date().toISOString(),
      }

      const saveQuery = initialFarm
        ? supabase
            .from('farms')
            .update(farmValues)
            .eq('id', initialFarm.id)
            .eq('user_id', user.id)
        : supabase.from('farms').insert(farmValues)

      const { data: savedFarm, error: saveError } = await saveQuery
        .select('id')
        .single()

      if (saveError) throw saveError

      if (report) {
        const safeName = report.name.replace(/[^a-zA-Z0-9._-]/g, '_')
        const filePath = `${user.id}/${savedFarm.id}/${Date.now()}-${safeName}`

        const { error: uploadError } = await supabase.storage
          .from('soil-reports')
          .upload(filePath, report, {
            contentType: report.type,
            upsert: false,
          })

        if (uploadError) {
          throw new Error(
            `Farm details saved, but report upload failed: ${uploadError.message}`
          )
        }

        const { data: linkedFarm, error: pathError } = await supabase
          .from('farms')
          .update({
            soil_report_path: filePath,
            updated_at: new Date().toISOString(),
          })
          .eq('id', savedFarm.id)
          .eq('user_id', user.id)
          .select('id')
          .maybeSingle()

        if (pathError) {
          throw new Error(
            `Farm details and report were uploaded, but the report could not be linked to this farm: ${pathError.message}`
          )
        }
        if (!linkedFarm) {
          throw new Error(
            'Farm details and report were uploaded, but the report could not be linked to this farm.'
          )
        }
      }

      setMessage(initialFarm ? 'Your farm has been updated!' : 'Your farm has been saved!')
      onComplete(savedFarm.id)
    } catch (error) {
      setMessage(getSaveErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function signOut() {
    setMessage('')
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Could not sign out: ${error.message}`
          : 'Could not sign out. Please try again.'
      )
    }
  }

  return (
    <section className="farm-setup">
      {onCancel && (
        <button
          type="button"
          className="farm-setup-close"
          onClick={onCancel}
          aria-label="Cancel adding farm"
        >
          ×
        </button>
      )}
      <button
        type="button"
        className="farm-setup-signout"
        onClick={signOut}
      >
        Sign out
      </button>
      <div className="farm-setup-heading">
        <span className="farm-setup-icon" aria-hidden="true">🌱</span>
        <p className="farm-setup-eyebrow">A little about your land</p>
        <h1 id="farm-setup-title">{initialFarm ? 'Edit farm details' : 'Add a farm'}</h1>
      </div>
      <p className="farm-setup-intro">
        These details help Annadata tailor future farming guidance to you.
      </p>

      <form className="farm-setup-form" onSubmit={submit}>
        <label>
          Farm name *
          <input
            value={farmName}
            onChange={(event) => setFarmName(event.target.value)}
            placeholder={`Farm ${nextFarmNumber}`}
            maxLength={80}
            required
          />
        </label>
        <div className="farm-pincode-field">
          <label htmlFor="farm-pincode">PIN code</label>
          <div className="farm-pincode-control">
            <input
              id="farm-pincode"
              type="text"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              pattern="[0-9]{6}"
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit PIN code"
              aria-describedby="farm-pincode-message"
              disabled={lookingUpPincode}
            />
            <button
              type="button"
              className="farm-pincode-button"
              onClick={lookupPincode}
              disabled={lookingUpPincode}
            >
              {lookingUpPincode ? 'Finding...' : 'Find location'}
            </button>
          </div>
          {lookupMessage && (
            <p
              className="farm-pincode-message"
              id="farm-pincode-message"
              role="status"
            >
              {lookupMessage}
            </p>
          )}
        </div>

        {postOffices.length > 1 && (
          <label>
            Post office / village
            <select
              value={selectedPostOffice}
              onChange={(e) => {
                const index = Number(e.target.value)
                const postOffice = postOffices[index]
                if (!postOffice) return
                setSelectedPostOffice(e.target.value)
                applyPostOffice(postOffice)
              }}
            >
              {postOffices.map((postOffice, index) => (
                <option key={`${postOffice.Name}-${postOffice.Block}-${index}`} value={index}>
                  {postOffice.Name} — {postOffice.Block || postOffice.District}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          State *
          <input
            value={state}
            onChange={e => setState(e.target.value)}
            placeholder="e.g. Maharashtra"
            required
          />
        </label>

        <label>
          District *
          <input
            value={district}
            onChange={e => setDistrict(e.target.value)}
            placeholder="Your district"
            required
          />
        </label>

        <label>
          Taluka / Block
          <input
            value={taluka}
            onChange={e => setTaluka(e.target.value)}
            placeholder="Your taluka or block"
          />
        </label>

        <label>
          Village or town *
          <input
            value={village}
            onChange={e => setVillage(e.target.value)}
            placeholder="Your village or town"
            required
          />
        </label>

        <label>
          Farm size in acres *
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={acres}
            onChange={e => setAcres(e.target.value)}
            placeholder="e.g. 2.5"
            required
          />
        </label>

        <label>
          Soil type *
          <select
            value={soil}
            onChange={e => setSoil(e.target.value)}
            required
          >
            <option value="">Select soil type</option>
            {soilTypes.map(item => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend>Water sources * (select all that apply)</legend>
          {waterTypes.map(item => (
            <label className="farm-check" key={item}>
              <input
                type="checkbox"
                checked={water.includes(item)}
                onChange={() => toggleWater(item)}
              />
              {item}
            </label>
          ))}
        </fieldset>

        <label>
          Crops grown (optional)
          <input
            value={crops}
            onChange={e => setCrops(e.target.value)}
            placeholder="e.g. cotton, soybean"
          />
        </label>

        <label>
          Irrigation method (optional)
          <input
            value={irrigation}
            onChange={e => setIrrigation(e.target.value)}
            placeholder="e.g. drip, sprinkler, flood"
          />
        </label>

        <label>
          Soil test report (optional)
          <span className="farm-hint">
            PDF, JPG or PNG; maximum 10 MB
          </span>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={e => setReport(e.target.files?.[0] ?? null)}
          />
        </label>

        {report && <p>Selected: {report.name}</p>}

        {message && <p className="farm-setup-message" role="status">{message}</p>}

        <button className="farm-setup-submit" type="submit" disabled={loading}>
          {loading ? 'Saving...' : initialFarm ? 'Save changes' : 'Save farm'}
        </button>
      </form>
    </section>
  )
}
