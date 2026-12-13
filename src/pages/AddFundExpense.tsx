import StatusMessage from '../components/StatusMessage'
import PageHeader from '../components/PageHeader'
import { Input } from '../components/FormControls'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, UtensilsCrossed, ShoppingBag, MoreHorizontal, Zap, Wrench } from 'lucide-react'
import { addFundExpense } from '../lib/groupFund'
import { errorMessage } from '../lib/errorMessage'
import { guardNotSuspended } from '../lib/suspension'
import Card from '../components/card'
import Button from '../components/Button'

const CATEGORIES = [
  { id: 'groceries', label: 'Groceries', icon: ShoppingBag },
  { id: 'food', label: 'Food', icon: UtensilsCrossed },
  { id: 'utilities', label: 'Utilities', icon: Zap },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'other', label: 'Other', icon: MoreHorizontal },
]

export default function AddFundExpense() {
  const { fundId } = useParams<{ fundId: string }>()
  const navigate = useNavigate()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [category, setCategory] = useState('groceries')
  const [paymentMode, setPaymentMode] = useState<'cash' | 'online'>('online')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!guardNotSuspended()) return
    setError('')
    if (!amount || Number(amount) <= 0) return setError('Enter a valid amount')
    if (!reason.trim()) return setError('Enter what this was spent on')
    if (!fundId) return

    setLoading(true)
    try {
      await addFundExpense(fundId, Number(amount), reason, category, paymentMode)
      navigate(`/group-fund/${fundId}`)
    } catch (err) {
      setError(errorMessage(err, 'Failed to add expense'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="app-page">
      <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-text-muted mb-3 text-sm">
        <ArrowLeft size={16} /> Back
      </button>
      <PageHeader title={<> Add Fund Expense </>} />

      <form onSubmit={handleSubmit}>
        <Card className="p-4 mb-4">
          {error && <StatusMessage>{error}</StatusMessage>}

          <label htmlFor="addfundexpense-field-4" className="block text-sm mb-1 text-text-muted font-medium">Amount</label>
          <div className="relative mb-4">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">₹</span>
            <Input id="addfundexpense-field-4"
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full pl-7 pr-3 py-2.5 border border-border rounded-xl text-lg font-medium focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <label className="block text-sm mb-2 text-text-muted font-medium">Category</label>
          <div className="grid grid-cols-5 gap-2 mb-4">
            {CATEGORIES.map(({ id, label, icon: Icon }) => (
              <button aria-pressed={category === id}
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={`flex flex-col items-center gap-1 py-3 rounded-xl border transition ${
                  category === id ? 'bg-primary text-white border-primary' : 'border-border text-text-muted hover:border-primary/40'
                }`}
              >
                <Icon size={16} />
                <span className="text-xs font-medium">{label}</span>
              </button>
            ))}
          </div>
                    <label className="block text-sm mb-2 text-text-muted font-medium">Paid From</label>
          <div className="flex gap-2 mb-4">
            <button aria-pressed={paymentMode === 'cash'}
              type="button"
              onClick={() => setPaymentMode('cash')}
              className={`flex-1 py-2 rounded-xl font-medium border text-sm transition ${
                paymentMode === 'cash' ? 'bg-primary text-white border-primary' : 'border-border text-text-muted'
              }`}
            >
              My Cash
            </button>
            <button aria-pressed={paymentMode === 'online'}
              type="button"
              onClick={() => setPaymentMode('online')}
              className={`flex-1 py-2 rounded-xl font-medium border text-sm transition ${
                paymentMode === 'online' ? 'bg-primary text-white border-primary' : 'border-border text-text-muted'
              }`}
            >
              My Online
            </button>
          </div>

          <label htmlFor="addfundexpense-field-5" className="block text-sm mb-1 text-text-muted font-medium">Spent On</label>
          <Input id="addfundexpense-field-5"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Weekly vegetables & rice"
            className="w-full px-3 py-2.5 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </Card>

        <Button type="submit" loading={loading} className="w-full">
          {loading ? 'Saving...' : 'Add Expense'}
        </Button>
      </form>
    </div>
  )
}
