import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ExpenseTracker from './ExpenseTracker'

const supabaseMocks = vi.hoisted(() => ({
  authGetUser: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
}))

vi.mock('./lib/supabase', () => ({
  supabase: {
    auth: { getUser: supabaseMocks.authGetUser },
    from: () => ({
      select: supabaseMocks.select,
      insert: supabaseMocks.insert,
      update: supabaseMocks.update,
      delete: supabaseMocks.delete,
    }),
  },
}))

const queryBuilder = {
  select: supabaseMocks.select,
  eq: supabaseMocks.eq,
  order: supabaseMocks.order,
  single: supabaseMocks.single,
  maybeSingle: supabaseMocks.maybeSingle,
}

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

const today = new Date()
const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

const existingExpense = {
  id: 'expense-1',
  farm_id: 'farm-1',
  amount: 1250,
  category: 'Seeds',
  expense_date: todayDate,
  crop: 'Cotton',
  note: 'Hybrid seeds',
}

describe('ExpenseTracker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    supabaseMocks.select.mockReturnValue(queryBuilder)
    supabaseMocks.eq.mockReturnValue(queryBuilder)
    supabaseMocks.order.mockResolvedValue({ data: [], error: null })
    supabaseMocks.authGetUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    supabaseMocks.insert.mockReturnValue(queryBuilder)
    supabaseMocks.update.mockReturnValue(queryBuilder)
    supabaseMocks.delete.mockReturnValue(queryBuilder)
  })

  afterEach(cleanup)

  it('loads farm-specific expenses and displays monthly and seasonal totals', async () => {
    supabaseMocks.order.mockResolvedValue({ data: [existingExpense], error: null })
    render(<ExpenseTracker farm={farm} />)

    expect(await screen.findByText('Hybrid seeds')).toBeTruthy()
    expect(screen.getAllByText('₹1,250.00')).toHaveLength(3)
    expect(supabaseMocks.eq).toHaveBeenCalledWith('farm_id', 'farm-1')
  })

  it('adds an expense for the current farm', async () => {
    const user = userEvent.setup()
    const savedExpense = { ...existingExpense, id: 'expense-2' }
    supabaseMocks.single.mockResolvedValue({ data: savedExpense, error: null })
    render(<ExpenseTracker farm={farm} />)
    await screen.findByText('No expenses recorded for this farm yet.')

    await user.type(screen.getByPlaceholderText('e.g. 1250'), '650')
    await user.selectOptions(screen.getByLabelText('Category *'), 'Labor')
    await user.type(screen.getByPlaceholderText('e.g. Cotton'), 'Cotton')
    await user.click(screen.getByRole('button', { name: 'Add expense' }))

    await waitFor(() => expect(supabaseMocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-1',
        farm_id: 'farm-1',
        amount: 650,
        category: 'Labor',
        crop: 'Cotton',
      })
    ))
    expect(await screen.findByText('Expense added.')).toBeTruthy()
  })

  it('updates an existing expense', async () => {
    const user = userEvent.setup()
    const updatedExpense = { ...existingExpense, amount: 1700 }
    supabaseMocks.order.mockResolvedValue({ data: [existingExpense], error: null })
    supabaseMocks.single.mockResolvedValue({ data: updatedExpense, error: null })
    render(<ExpenseTracker farm={farm} />)
    await screen.findByText('Hybrid seeds')

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const amountInput = screen.getByPlaceholderText('e.g. 1250')
    await user.clear(amountInput)
    await user.type(amountInput, '1700')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(supabaseMocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1700, farm_id: 'farm-1' })
    ))
    expect(await screen.findByText('Expense updated.')).toBeTruthy()
  })

  it('deletes an expense after confirmation', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    supabaseMocks.order.mockResolvedValue({ data: [existingExpense], error: null })
    supabaseMocks.maybeSingle.mockResolvedValue({
      data: { id: existingExpense.id },
      error: null,
    })
    render(<ExpenseTracker farm={farm} />)
    await screen.findByText('Hybrid seeds')

    await user.click(screen.getByRole('button', { name: 'Delete Seeds expense' }))

    await waitFor(() => expect(supabaseMocks.delete).toHaveBeenCalled())
    expect(await screen.findByText('No expenses recorded for this farm yet.')).toBeTruthy()
    expect(screen.getByText('Expense deleted.')).toBeTruthy()
  })

  it('shows a clear message when the migration has not been applied', async () => {
    supabaseMocks.order.mockResolvedValue({
      data: null,
      error: { code: '42P01', message: 'relation farm_expenses does not exist' },
    })
    render(<ExpenseTracker farm={farm} />)

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Apply the farm expenses migration'
    )
  })
})
