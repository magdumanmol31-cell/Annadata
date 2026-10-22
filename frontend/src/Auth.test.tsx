import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Auth from './Auth'

const authMocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithOAuth: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))

vi.mock('./lib/supabase', () => ({
  supabase: { auth: authMocks },
}))

describe('Auth', () => {
  afterEach(cleanup)

  beforeEach(() => {
    for (const mock of Object.values(authMocks)) {
      mock.mockReset().mockResolvedValue({ error: null })
    }
  })

  it('logs in with email and password', async () => {
    const user = userEvent.setup()
    render(<Auth />)

    await user.type(screen.getByPlaceholderText('Email address'), 'farmer@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'harvest123')
    await user.click(screen.getByRole('button', { name: 'Login' }))

    await waitFor(() => {
      expect(authMocks.signInWithPassword).toHaveBeenCalledWith({
        email: 'farmer@example.com',
        password: 'harvest123',
      })
    })
  })

  it('creates an email account with the supplied name', async () => {
    const user = userEvent.setup()
    render(<Auth />)

    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await user.type(screen.getByPlaceholderText('Full name'), 'Asha Farmer')
    await user.type(screen.getByPlaceholderText('Email address'), 'asha@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'harvest123')
    await user.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() => {
      expect(authMocks.signUp).toHaveBeenCalledWith({
        email: 'asha@example.com',
        password: 'harvest123',
        options: { data: { full_name: 'Asha Farmer' } },
      })
    })
  })

  it('sends and verifies a phone OTP', async () => {
    const user = userEvent.setup()
    render(<Auth />)

    await user.click(screen.getByRole('button', { name: /Mobile number/ }))
    await user.type(screen.getByPlaceholderText(/10-digit mobile/), '9876543210')
    await user.click(screen.getByRole('button', { name: 'Send OTP' }))

    await screen.findByPlaceholderText('SMS verification code')
    expect(authMocks.signInWithOtp).toHaveBeenCalledWith({
      phone: '+919876543210',
      options: { shouldCreateUser: false },
    })

    await user.type(screen.getByPlaceholderText('SMS verification code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify OTP' }))

    await waitFor(() => {
      expect(authMocks.verifyOtp).toHaveBeenCalledWith({
        phone: '+919876543210',
        token: '123456',
        type: 'sms',
      })
    })
  })

  it('explains when phone signups are disabled in Supabase', async () => {
    const user = userEvent.setup()
    authMocks.signInWithOtp.mockResolvedValue({
      error: new Error('Signups not allowed for otp'),
    })
    render(<Auth />)

    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await user.click(screen.getByRole('button', { name: /Mobile number/ }))
    await user.type(screen.getByPlaceholderText(/10-digit mobile/), '9876543210')
    await user.click(screen.getByRole('button', { name: 'Send OTP' }))

    expect((await screen.findByRole('status')).textContent).toContain(
      'Phone sign-up is disabled in Supabase'
    )
    expect(authMocks.signInWithOtp).toHaveBeenCalledWith({
      phone: '+919876543210',
      options: { shouldCreateUser: true },
    })
  })

  it('rejects invalid phone numbers before requesting an OTP', async () => {
    const user = userEvent.setup()
    render(<Auth />)

    await user.click(screen.getByRole('button', { name: /Mobile number/ }))
    await user.type(screen.getByPlaceholderText(/10-digit mobile/), '12345')
    await user.click(screen.getByRole('button', { name: 'Send OTP' }))

    expect((await screen.findByRole('status')).textContent).toContain(
      'Enter a valid phone number'
    )
    expect(authMocks.signInWithOtp).not.toHaveBeenCalled()
  })

  it('starts Google OAuth', async () => {
    const user = userEvent.setup()
    render(<Auth />)

    await user.click(screen.getByRole('button', { name: /Continue with Google/ }))

    await waitFor(() => {
      expect(authMocks.signInWithOAuth).toHaveBeenCalledWith({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
    })
  })
})