import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Farm } from './App'
import { supabase } from './lib/supabase'

type Expense = {
  id: string
  farm_id: string
  amount: number
  category: string
  expense_date: string
  crop: string | null
  note: string | null
}

type ExpenseDraft = {
  amount: string
  category: string
  expense_date: string
  crop: string
  note: string
}

const categories = [
  'Seeds',
  'Fertilizer',
  'Pesticides',
  'Labor',
  'Irrigation',
  'Machinery',
  'Transport',
  'Other',
]

function localDateValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function emptyDraft(): ExpenseDraft {
  return {
    amount: '',
    category: categories[0],
    expense_date: localDateValue(new Date()),
    crop: '',
    note: '',
  }
}

function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount)
}

function getSeasonRange(date: Date): { name: string; start: string; end: string } {
  const year = date.getFullYear()
  const month = date.getMonth() + 1

  if (month >= 6 && month <= 10) {
    return { name: 'Kharif', start: `${year}-06-01`, end: `${year}-10-31` }
  }
  if (month === 11 || month === 12) {
    return { name: 'Rabi', start: `${year}-11-01`, end: `${year + 1}-03-31` }
  }
  if (month <= 3) {
    return { name: 'Rabi', start: `${year - 1}-11-01`, end: `${year}-03-31` }
  }
  return { name: 'Zaid', start: `${year}-04-01`, end: `${year}-05-31` }
}

function getErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = String(error.message)
    const code = 'code' in error ? String(error.code) : ''
    if (
      code === '42P01' ||
      code === 'PGRST205' ||
      /farm_expenses.*(does not exist|not found|schema cache)/i.test(message)
    ) {
      return 'The farm expenses table is missing. Apply the farm expenses migration in supabase/migrations, then refresh.'
    }
    return message
  }
  return 'Please try again.'
}

export default function ExpenseTracker({ farm }: { farm: Farm }) {
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [draft, setDraft] = useState<ExpenseDraft>(emptyDraft)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadExpenses() {
      const { data, error: loadError } = await supabase
        .from('farm_expenses')
        .select('id, farm_id, amount, category, expense_date, crop, note')
        .eq('farm_id', farm.id)
        .order('expense_date', { ascending: false })

      if (!active) return
      if (loadError) {
        setError(`Could not load expenses: ${getErrorMessage(loadError)}`)
      } else {
        setExpenses((data ?? []) as Expense[])
      }
      setLoading(false)
    }

    void loadExpenses()
    return () => {
      active = false
    }
  }, [farm.id])

  const now = new Date()
  const currentMonth = localDateValue(new Date(now.getFullYear(), now.getMonth(), 1))
    .slice(0, 7)
  const season = getSeasonRange(now)
  const monthlyTotal = expenses.reduce(
    (total, expense) =>
      expense.expense_date.startsWith(currentMonth)
        ? total + Number(expense.amount)
        : total,
    0
  )
  const seasonTotal = expenses.reduce(
    (total, expense) =>
      expense.expense_date >= season.start && expense.expense_date <= season.end
        ? total + Number(expense.amount)
        : total,
    0
  )

  function startEditing(expense: Expense) {
    setEditingExpense(expense)
    setDraft({
      amount: String(expense.amount),
      category: expense.category,
      expense_date: expense.expense_date,
      crop: expense.crop ?? '',
      note: expense.note ?? '',
    })
    setMessage('')
    setError('')
  }

  function cancelEditing() {
    setEditingExpense(null)
    setDraft(emptyDraft())
    setMessage('')
  }

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setError('')
    const amount = Number(draft.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter an expense amount greater than zero.')
      return
    }

    setSaving(true)
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user) throw new Error('Your session has expired. Please log in again.')

      const values = {
        user_id: user.id,
        farm_id: farm.id,
        amount,
        category: draft.category,
        expense_date: draft.expense_date,
        crop: draft.crop.trim() || null,
        note: draft.note.trim() || null,
        updated_at: new Date().toISOString(),
      }
      const result = editingExpense
        ? await supabase
            .from('farm_expenses')
            .update(values)
            .eq('id', editingExpense.id)
            .eq('farm_id', farm.id)
            .select('id, farm_id, amount, category, expense_date, crop, note')
            .single()
        : await supabase
            .from('farm_expenses')
            .insert(values)
            .select('id, farm_id, amount, category, expense_date, crop, note')
            .single()

      if (result.error) throw result.error
      const savedExpense = result.data as Expense
      setExpenses((current) => {
        const updated = editingExpense
          ? current.map((item) => item.id === savedExpense.id ? savedExpense : item)
          : [...current, savedExpense]
        return updated.sort((left, right) =>
          right.expense_date.localeCompare(left.expense_date)
        )
      })
      setEditingExpense(null)
      setDraft(emptyDraft())
      setMessage(editingExpense ? 'Expense updated.' : 'Expense added.')
    } catch (saveError) {
      setError(`Could not save expense: ${getErrorMessage(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  async function deleteExpense(expense: Expense) {
    if (!window.confirm(`Delete this ${expense.category.toLowerCase()} expense?`)) return
    setDeletingId(expense.id)
    setMessage('')
    setError('')
    try {
      const { data: deletedExpense, error: deleteError } = await supabase
        .from('farm_expenses')
        .delete()
        .eq('id', expense.id)
        .eq('farm_id', farm.id)
        .select('id')
        .maybeSingle()
      if (deleteError) throw deleteError
      if (!deletedExpense) throw new Error('Expense could not be deleted. Refresh and try again.')
      setExpenses((current) => current.filter((item) => item.id !== expense.id))
      if (editingExpense?.id === expense.id) cancelEditing()
      setMessage('Expense deleted.')
    } catch (deleteError) {
      setError(`Could not delete expense: ${getErrorMessage(deleteError)}`)
    } finally {
      setDeletingId('')
    }
  }

  return (
    <section className="expense-tracker" aria-label={`Expenses for ${farm.farm_name}`}>
      <div className="expense-tracker-heading">
        <div>
          <p className="farmer-dashboard-content-eyebrow">FARM RECORDS</p>
          <h3>Expenses · {farm.farm_name}</h3>
          <p>Keep track of what you spend on this farm.</p>
        </div>
      </div>

      <div className="expense-totals" aria-label="Expense totals">
        <article>
          <span>This month</span>
          <strong>{formatRupees(monthlyTotal)}</strong>
        </article>
        <article>
          <span>{season.name} season</span>
          <strong>{formatRupees(seasonTotal)}</strong>
        </article>
      </div>

      <form className="expense-form" onSubmit={submitExpense}>
        <h4>{editingExpense ? 'Edit expense' : 'Add an expense'}</h4>
        <div className="expense-form-grid">
          <label>
            Amount (₹) *
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={draft.amount}
              onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
              placeholder="e.g. 1250"
            />
          </label>
          <label>
            Category *
            <select
              required
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value })}
            >
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select>
          </label>
          <label>
            Date *
            <input
              type="date"
              required
              value={draft.expense_date}
              onChange={(event) => setDraft({ ...draft, expense_date: event.target.value })}
            />
          </label>
          <label>
            Crop (optional)
            <input
              value={draft.crop}
              onChange={(event) => setDraft({ ...draft, crop: event.target.value })}
              maxLength={100}
              placeholder="e.g. Cotton"
            />
          </label>
          <label className="expense-note-field">
            Note (optional)
            <input
              value={draft.note}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              maxLength={500}
              placeholder="Add a short detail"
            />
          </label>
        </div>
        <div className="expense-form-actions">
          <button type="submit" disabled={saving}>
            {saving ? 'Saving…' : editingExpense ? 'Save changes' : 'Add expense'}
          </button>
          {editingExpense && (
            <button type="button" className="expense-cancel-button" onClick={cancelEditing}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {message && <p className="expense-message" role="status">{message}</p>}
      {error && <p className="expense-error" role="alert">{error}</p>}

      <div className="expense-list-heading">
        <h4>Expense history</h4>
        <span>{expenses.length} {expenses.length === 1 ? 'record' : 'records'}</span>
      </div>
      {loading ? (
        <p className="expense-empty" role="status">Loading expenses…</p>
      ) : expenses.length === 0 ? (
        <p className="expense-empty">No expenses recorded for this farm yet.</p>
      ) : (
        <ul className="expense-list">
          {expenses.map((expense) => (
            <li key={expense.id}>
              <div className="expense-item-main">
                <strong>{expense.category}</strong>
                <span>{expense.expense_date}{expense.crop ? ` · ${expense.crop}` : ''}</span>
                {expense.note && <p>{expense.note}</p>}
              </div>
              <strong className="expense-item-amount">{formatRupees(Number(expense.amount))}</strong>
              <div className="expense-item-actions">
                <button type="button" onClick={() => startEditing(expense)}>Edit</button>
                <button
                  type="button"
                  disabled={deletingId === expense.id}
                  onClick={() => void deleteExpense(expense)}
                  aria-label={`Delete ${expense.category} expense`}
                >
                  {deletingId === expense.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
