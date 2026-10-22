
import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'

type LoginMode = 'email' | 'phone' | 'farmer'

function normalizePhoneNumber(value: string): string | null {
  const phoneNumber = value.replace(/[\s()-]/g, '')

  if (/^\d{10}$/.test(phoneNumber)) return `+91${phoneNumber}`
  if (/^\+91\d{10}$/.test(phoneNumber)) return phoneNumber
  if (/^\+[1-9]\d{7,14}$/.test(phoneNumber)) return phoneNumber

  return null
}

function authErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return 'Something went wrong.'

  if (/signups? not allowed for otp|signup.*disabled/i.test(error.message)) {
    return 'Phone sign-up is disabled in Supabase. Enable new user sign-ups in Authentication settings and configure phone authentication with an SMS provider. Existing users can choose Log in.'
  }

  return error.message
}

export default function Auth() {
  const [mode, setMode] = useState<LoginMode>('email')
  const [signup, setSignup] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [otpPhone, setOtpPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  async function resetPassword() {
    if (!email) {
      setMessage('Enter your email address first.')
      return
    }

    setMessage('')
    setLoading(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email)
      if (error) throw error
      setMessage('If your account exists, a reset email will be sent.')
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not send the reset email.'
      )
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMessage('')

    const normalizedPhone = mode === 'phone' ? normalizePhoneNumber(phone) : null
    if (mode === 'phone' && !otpSent && !normalizedPhone) {
      setMessage('Enter a valid phone number, such as 9876543210 or +919876543210.')
      return
    }

    setLoading(true)

    try {
      if (mode === 'email') {
        const result = signup
          ? await supabase.auth.signUp({
              email,
              password,
              options: { data: { full_name: fullName } },
            })
          : await supabase.auth.signInWithPassword({
              email,
              password,
            })

        if (result.error) throw result.error

        setMessage(
          signup
            ? 'Account created. Check your email if confirmation is required.'
            : 'Login successful!'
        )
      } else if (mode === 'phone') {
        if (!otpSent) {
          const requestPhone = normalizedPhone ?? otpPhone
          const result = await supabase.auth.signInWithOtp({
            phone: requestPhone,
            options: { shouldCreateUser: signup },
          })
          if (result.error) throw result.error
          setOtpPhone(requestPhone)
          setOtpSent(true)
          setMessage('OTP sent. Enter the code received by SMS.')
        } else {
          const result = await supabase.auth.verifyOtp({
            phone: otpPhone,
            token: otp,
            type: 'sms',
          })
          if (result.error) throw result.error
          setMessage('Phone verified successfully!')
        }
      } else {
        setMessage(
          'Farmer ID verification is not connected yet. Please use Email or Mobile Number.'
        )
      }
    } catch (error) {
      setMessage(authErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  async function googleLogin() {
    setMessage('')
    setLoading(true)

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (error) throw error
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Google login failed.'
      )
      setLoading(false)
    }
  }

  function chooseMode(nextMode: LoginMode) {
    setMode(nextMode)
    setOtp('')
    setOtpSent(false)
    setOtpPhone('')
    setMessage('')
  }

  return (
    <section className="auth-panel">
      <div className="auth-heading">
        <div className="auth-logo" aria-hidden="true">🌾</div>
        <h2>{signup ? 'Join Annadata' : 'Welcome Back'}</h2>
        <p>
          {signup
            ? 'Create your account and grow with us'
            : 'Log in to grow with India’s farming community'}
        </p>
      </div>

      <div className="auth-switch" aria-label="Account type">
        <button
          type="button"
          className={!signup ? 'active' : ''}
          aria-pressed={!signup}
          onClick={() => setSignup(false)}
        >
          Log in
        </button>
        <button
          type="button"
          className={signup ? 'active' : ''}
          aria-pressed={signup}
          onClick={() => {
            setSignup(true)
            setMode('email')
            setOtp('')
            setOtpSent(false)
            setOtpPhone('')
            setMessage('')
          }}
        >
          Create account
        </button>
      </div>

      <div className="auth-options" aria-label="Choose a sign-in method">
        <button
          type="button"
          className={mode === 'email' ? 'auth-option active' : 'auth-option'}
          aria-pressed={mode === 'email'}
          onClick={() => chooseMode('email')}
        >
          <span className="auth-option-icon" aria-hidden="true">@</span>
          <span className="auth-option-copy"><strong>Email</strong><small>Use your email address</small></span>
        </button>
        <button
          type="button"
          className={mode === 'phone' ? 'auth-option active' : 'auth-option'}
          aria-pressed={mode === 'phone'}
          onClick={() => chooseMode('phone')}
        >
          <span className="auth-option-icon" aria-hidden="true">&#9742;</span>
          <span className="auth-option-copy"><strong>Mobile number</strong><small>Get a code by SMS</small></span>
        </button>
        <button
          type="button"
          className={mode === 'farmer' ? 'auth-option active' : 'auth-option'}
          aria-pressed={mode === 'farmer'}
          onClick={() => chooseMode('farmer')}
        >
          <span className="auth-option-icon" aria-hidden="true">ID</span>
          <span className="auth-option-copy"><strong>Farmer ID</strong><small>Verification coming soon</small></span>
        </button>
        <button
          type="button"
          className="auth-option auth-google-option"
          onClick={googleLogin}
          disabled={loading}
        >
          <span className="auth-option-icon google-mark" aria-hidden="true">G</span>
          <span className="auth-option-copy"><strong>Continue with Google</strong><small>Use your Google account</small></span>
        </button>
      </div>

      <form className="auth-form" onSubmit={submit}>
        {mode === 'email' && (
          <>
            {signup && (
              <input
                type="text"
                placeholder="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            )}
            <input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
            <div className="password-field">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={6}
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </>
        )}

        {mode === 'phone' && (
          <>
            <input
              type="tel"
              placeholder="10-digit mobile or +919876543210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              disabled={otpSent}
              required
            />
            {otpSent && (
              <input
                type="text"
                placeholder="SMS verification code"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                autoComplete="one-time-code"
                required
              />
            )}
          </>
        )}

        {mode === 'farmer' && (
          <p className="auth-coming-soon" role="status">
            Farmer ID verification is not available yet. Choose Email, Mobile number, or Google to continue.
          </p>
        )}

        {mode === 'email' && !signup && (
          <button
            type="button"
            className="forgot-link"
            onClick={resetPassword}
            disabled={loading}
          >
            Forgot password?
          </button>
        )}

        {mode !== 'farmer' && (
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'phone'
                ? otpSent ? 'Verify OTP' : 'Send OTP'
                : signup ? 'Create Account' : 'Login'}
          </button>
        )}
      </form>

      {message && <p className="auth-message" role="status">{message}</p>}

      <p className="auth-legal">
        By continuing, you agree to Annadata’s terms and privacy policy.
      </p>
    </section>
  )
}
