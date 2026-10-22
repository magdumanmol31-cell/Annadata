import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Auth from './Auth'
import FarmSetup from './FarmSetup'
import FarmerDashboard from './FarmerDashboard'
import './App.css'

export type Farm = {
  id: string
  farm_name: string
  pincode: string | null
  state: string
  district: string
  taluka: string | null
  village: string
  farm_acres: number
  soil_type: string
  water_sources: string[]
  crops: string | null
  irrigation_method: string | null
  soil_report_path?: string | null
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [showAuth, setShowAuth] = useState(false)
  const [showFarmSetup, setShowFarmSetup] = useState(false)
  const [editingFarm, setEditingFarm] = useState<Farm | null>(null)
  const [farms, setFarms] = useState<Farm[]>([])
  const [selectedFarmId, setSelectedFarmId] = useState('')
  const [farmsLoadedForUserId, setFarmsLoadedForUserId] = useState('')
  const [farmsError, setFarmsError] = useState('')
  const [showAccountMenu, setShowAccountMenu] = useState(false)
  const [farmRefreshKey, setFarmRefreshKey] = useState(0)
  const [farmActionError, setFarmActionError] = useState('')
  const [deletingFarmId, setDeletingFarmId] = useState('')

  useEffect(() => {
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session)
    })

    const { data } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession)
        if (nextSession) {
          setShowAuth(false)
        } else {
          setFarms([])
          setSelectedFarmId('')
          setFarmsLoadedForUserId('')
          setFarmsError('')
          setShowFarmSetup(false)
          setEditingFarm(null)
          setShowAccountMenu(false)
          setFarmActionError('')
        }
      }
    )

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user.id

  useEffect(() => {
    if (!userId) return

    const currentUserId = userId
    let active = true

    async function loadFarms() {
      setFarmsError('')
      const { data, error } = await supabase
        .from('farms')
        .select('id, farm_name, pincode, state, district, taluka, village, farm_acres, soil_type, water_sources, crops, irrigation_method, soil_report_path')
        .eq('user_id', currentUserId)
        .order('created_at', { ascending: true })

      if (!active) return

      if (error) {
        console.error('Could not load farms:', error)
        setFarmsError(
          'Could not load your farms. Apply the latest migrations in supabase/migrations, then refresh.'
        )
        setFarmsLoadedForUserId(currentUserId)
        return
      }

      const loadedFarms = data as Farm[]
      setFarms(loadedFarms)
      setSelectedFarmId((currentId) =>
        loadedFarms.some((farm) => farm.id === currentId)
          ? currentId
          : loadedFarms[0]?.id ?? ''
      )
      setShowFarmSetup(loadedFarms.length === 0)
      setFarmsLoadedForUserId(currentUserId)
    }

    void loadFarms()
    return () => {
      active = false
    }
  }, [userId, farmRefreshKey])

  const farmsLoading = Boolean(userId && farmsLoadedForUserId !== userId)
  const selectedFarm = farms.find((farm) => farm.id === selectedFarmId)
  const farmerName =
    typeof session?.user.user_metadata.full_name === 'string'
      ? session.user.user_metadata.full_name
      : 'Annadata farmer'

  return (
    <main className={`app${session ? ' app-dashboard' : ''}`}>
      <header className="topbar">
        <div className="brand-group">
          <a className="brand-icon" href="#" aria-label="Annadata home">
            🌾
          </a>

          <a className="brand" href="#">
            <span>ANNADATA</span>
            <span className="tagline">
              Technology for those who feed India
            </span>
          </a>
        </div>

        <div className="auth-buttons">
          {session ? (
            <div className="account-menu">
              <button
                type="button"
                className="account-avatar"
                aria-label="Open account and farm menu"
                aria-expanded={showAccountMenu}
                onClick={() => setShowAccountMenu((open) => !open)}
              >
                {farmerName.trim().charAt(0).toUpperCase() || 'A'}
              </button>
              {showAccountMenu && (
                <div className="account-menu-panel">
                  <p className="account-menu-name">{farmerName}</p>
                  <p className="account-menu-label">Your farms</p>
                  {farms.map((farm, index) => (
                    <div className="account-farm-row" key={farm.id}>
                      <button
                        type="button"
                        className={`account-farm-option${farm.id === selectedFarmId ? ' selected' : ''}`}
                        onClick={() => {
                          setSelectedFarmId(farm.id)
                          setShowAccountMenu(false)
                          setFarmActionError('')
                        }}
                      >
                        <span>{farm.farm_name || `Farm ${index + 1}`}</span>
                        <span>{farm.village}, {farm.district}</span>
                      </button>
                      <div className="account-farm-actions">
                        <button
                          type="button"
                          aria-label={`Edit ${farm.farm_name}`}
                          onClick={() => {
                            setEditingFarm(farm)
                            setShowFarmSetup(true)
                            setShowAccountMenu(false)
                            setFarmActionError('')
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${farm.farm_name}`}
                          disabled={deletingFarmId === farm.id}
                          onClick={async () => {
                            if (!window.confirm(`Delete "${farm.farm_name}"? This cannot be undone.`)) {
                              return
                            }
                            if (!userId) return
                            setDeletingFarmId(farm.id)
                            setFarmActionError('')
                            try {
                              const { data: deletedFarm, error } = await supabase
                                .from('farms')
                                .delete()
                                .eq('id', farm.id)
                                .eq('user_id', userId)
                                .select('id')
                                .maybeSingle()

                              if (error) throw error
                              if (!deletedFarm) {
                                throw new Error('Farm could not be deleted. Refresh and try again.')
                              }

                              const remainingFarms = farms.filter((item) => item.id !== farm.id)
                              setFarms(remainingFarms)
                              if (selectedFarmId === farm.id) {
                                setSelectedFarmId(remainingFarms[0]?.id ?? '')
                              }
                              if (!remainingFarms.length) setShowFarmSetup(true)
                              setFarmRefreshKey((currentKey) => currentKey + 1)
                            } catch (error) {
                              console.error('Could not delete farm:', error)
                              setFarmActionError(
                                error instanceof Error
                                  ? error.message
                                  : 'Farm could not be deleted. Refresh and try again.'
                              )
                            } finally {
                              setDeletingFarmId('')
                            }
                          }}
                        >
                          {deletingFarmId === farm.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {farmActionError && (
                    <p className="account-menu-error" role="alert">{farmActionError}</p>
                  )}
                  <button
                    type="button"
                    className="account-add-farm"
                    onClick={() => {
                      setShowAccountMenu(false)
                      setEditingFarm(null)
                      setShowFarmSetup(true)
                    }}
                  >
                    + Add farm
                  </button>
                  <button
                    type="button"
                    className="account-signout"
                    onClick={() => void supabase.auth.signOut()}
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <button
                className="login-button"
                onClick={() => setShowAuth(true)}
              >
                Login
              </button>

              <button
                className="signup-button"
                onClick={() => setShowAuth(true)}
              >
                Create Account
              </button>
            </>
          )}
        </div>
      </header>

      {!session && (
        <section className="hero">
          <p className="eyebrow">FARMER-FIRST AGRICULTURE</p>

          <h1>Growing India's future, together.</h1>

          <p className="intro">
            Helpful agricultural information, designed around the people
            who nourish our nation.
          </p>

          <p className="hero-tagline">
            The Hands That Feed India.
            <br />
            The Future That Grows India.
          </p>
        </section>
      )}

      {session && !showFarmSetup && !farmsLoading && (
        <>
          {farmsError && (
            <p className="farms-error" role="alert">{farmsError}</p>
          )}
          {selectedFarm && (
            <FarmerDashboard
              key={selectedFarm.id}
              farmerName={farmerName}
              farm={selectedFarm}
            />
          )}
        </>
      )}
      {session && farmsLoading && (
        <p className="farms-loading" role="status">Loading your farms…</p>
      )}
      {session?.user?.id && showFarmSetup && (
        <div
          className="farm-setup-overlay"
        >
          <div
            className="farm-setup-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="farm-setup-title"
          >
            <FarmSetup
              key={editingFarm?.id ?? `new-farm-${farms.length + 1}`}
              initialFarm={editingFarm ?? undefined}
              nextFarmNumber={farms.length + 1}
              onCancel={farms.length > 0 ? () => {
                setShowFarmSetup(false)
                setEditingFarm(null)
              } : undefined}
              onComplete={(farmId) => {
                setSelectedFarmId(farmId)
                setShowFarmSetup(false)
                setEditingFarm(null)
                setFarmRefreshKey((currentKey) => currentKey + 1)
              }}
            />
          </div>
        </div>
      )}

      {showAuth && (
        <div className="auth-overlay" onClick={() => setShowAuth(false)}>
          <div
            className="auth-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="auth-close"
              onClick={() => setShowAuth(false)}
              aria-label="Close login form"
            >
              ×
            </button>

            <Auth />
          </div>
        </div>
      )}

      {!session && (
        <footer className="footer">
          <p>Annadata — Honouring our farmers, cultivating our future.</p>
        </footer>
      )}
    </main>
  )
}

export default App
