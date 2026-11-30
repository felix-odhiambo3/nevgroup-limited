
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Wallet,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  ReceiptText,
  CreditCard,
  CheckCircle,
  Ban,
  XCircle,
  ArrowDownCircle,
  Clock,
  AlertCircle,
} from 'lucide-react'

import { useAuth } from '../features/auth/AuthContext'
import {
  canPerform,
  getUserRole,
} from '../config/rolePermissions'

import {
  getCreditAccounts,
  getCreditLedger,
  createCreditCustomer,
  createCreditAccount,
  approveCreditAccount,
  suspendCreditAccount,
  closeCreditAccount,
  recordCreditPayment,
  getCreditErrorMessage,
} from '../api/credit'

const money = (value) =>
  new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
  }).format(Number(value || 0))

const getOutstanding = (entries) =>
  entries.reduce((total, entry) => {
    const amount = Number(entry.amount || 0)
    return total + (entry.entry_type === 'CHARGE' ? amount : -amount)
  }, 0)

const getTotal = (entries, type) =>
  entries
    .filter((entry) => entry.entry_type === type)
    .reduce((total, entry) => total + Number(entry.amount || 0), 0)

const makeIdempotencyKey = () =>
  globalThis.crypto?.randomUUID?.() ||
  `credit-payment-${Date.now()}-${Math.random().toString(36).slice(2)}`

const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100'

const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50'

function StatusBadge({ status }) {
  const styles = {
    ACTIVE: 'bg-emerald-100 text-emerald-700',
    PENDING: 'bg-amber-100 text-amber-700',
    SUSPENDED: 'bg-red-100 text-red-700',
    CLOSED: 'bg-slate-200 text-slate-700',
  }

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-bold ${styles[status] || styles.PENDING}`}>
      {status}
    </span>
  )
}

export default function CreditAccountsPage() {
  const { user } = useAuth()
  const role = getUserRole(user)

  const canManage = canPerform(user, 'creditAccounts.manage')
  const canRecordPayment = canPerform(user, 'creditLedger.recordPayment')

  const [accounts, setAccounts] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [ledger, setLedger] = useState([])
  const [loading, setLoading] = useState(true)
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [search, setSearch] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [showPayment, setShowPayment] = useState(false)

  const [accountForm, setAccountForm] = useState({
    full_name: '',
    phone_number: '',
    email: '',
    account_number: '',
    unlimited: false,
    credit_limit: '',
    payment_terms_days: '30',
  })

  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    method: 'CASH',
    reference_id: '',
    description: '',
  })

  const selectedAccount = accounts.find(
    (account) => String(account.id) === String(selectedId)
  )

  const refreshAccounts = useCallback(async (preferredId) => {
    const data = await getCreditAccounts()
    setAccounts(data)

    setSelectedId((current) => {
      const wanted = preferredId ?? current
      const match = data.find((account) => String(account.id) === String(wanted))
      return match ? String(match.id) : data[0] ? String(data[0].id) : ''
    })

    return data
  }, [])

  const refreshLedger = useCallback(async (accountId) => {
    if (!accountId) {
      setLedger([])
      return
    }

    setLedgerLoading(true)
    try {
      const data = await getCreditLedger(accountId)
      setLedger(data)
    } finally {
      setLedgerLoading(false)
    }
  }, [])

  useEffect(() => {
    let mounted = true

    const load = async () => {
      setLoading(true)
      setError('')

      try {
        const data = await getCreditAccounts()
        if (!mounted) return

        setAccounts(data)
        setSelectedId(data[0] ? String(data[0].id) : '')
      } catch (err) {
        if (mounted) setError(getCreditErrorMessage(err))
      } finally {
        if (mounted) setLoading(false)
      }
    }

    load()

    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    let mounted = true

    const load = async () => {
      if (!selectedId) {
        setLedger([])
        return
      }

      setLedgerLoading(true)
      try {
        const data = await getCreditLedger(selectedId)
        if (mounted) setLedger(data)
      } catch (err) {
        if (mounted) setError(getCreditErrorMessage(err))
      } finally {
        if (mounted) setLedgerLoading(false)
      }
    }

    load()

    return () => {
      mounted = false
    }
  }, [selectedId])

  const outstanding = useMemo(() => getOutstanding(ledger), [ledger])
  const totalInvoiced = useMemo(() => getTotal(ledger, 'CHARGE'), [ledger])
  const totalPaid = useMemo(() => getTotal(ledger, 'PAYMENT'), [ledger])

  const availableCredit = selectedAccount?.credit_limit == null
    ? null
    : Number(selectedAccount.credit_limit) - outstanding

  const filteredAccounts = accounts.filter((account) => {
    const term = search.trim().toLowerCase()
    if (!term) return true

    return [
      account.customer_name,
      account.customer_phone,
      account.account_number,
      account.status,
    ].some((value) => String(value || '').toLowerCase().includes(term))
  })

  const clearMessages = () => {
    setError('')
    setSuccess('')
  }

  const handleRefresh = async () => {
    clearMessages()
    setLoading(true)

    try {
      await refreshAccounts(selectedId)
      if (selectedId) await refreshLedger(selectedId)
      setSuccess('Credit account information refreshed.')
    } catch (err) {
      setError(getCreditErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  const handleCreateAccount = async (event) => {
    event.preventDefault()
    clearMessages()

    if (!accountForm.unlimited && Number(accountForm.credit_limit) <= 0) {
      setError('Enter a valid credit limit, or select unlimited credit.')
      return
    }

    setSaving(true)

    try {
      const customer = await createCreditCustomer({
        full_name: accountForm.full_name.trim(),
        phone_number: accountForm.phone_number.trim(),
        ...(accountForm.email.trim() ? { email: accountForm.email.trim() } : {}),
      })

      const account = await createCreditAccount({
        customer: customer.id,
        account_number: accountForm.account_number.trim(),
        credit_limit: accountForm.unlimited
          ? null
          : Number(accountForm.credit_limit),
        payment_terms_days: Number(accountForm.payment_terms_days),
      })

      await refreshAccounts(account.id)

      setShowCreate(false)
      setAccountForm({
        full_name: '',
        phone_number: '',
        email: '',
        account_number: '',
        unlimited: false,
        credit_limit: '',
        payment_terms_days: '30',
      })

      setSuccess('Customer and credit account created. The account is awaiting approval.')
    } catch (err) {
      setError(getCreditErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handleAccountAction = async (action) => {
    if (!selectedAccount) return

    clearMessages()
    setSaving(true)

    try {
      if (action === 'approve') {
        await approveCreditAccount(selectedAccount.id)
      } else if (action === 'suspend') {
        await suspendCreditAccount(selectedAccount.id)
      } else if (action === 'close') {
        if (!window.confirm('Are you sure you want to close this credit account?')) {
          setSaving(false)
          return
        }
        await closeCreditAccount(selectedAccount.id)
      }

      await refreshAccounts(selectedAccount.id)
      setSuccess(`Credit account ${action}d successfully.`)
    } catch (err) {
      setError(getCreditErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handlePayment = async (event) => {
    event.preventDefault()
    if (!selectedAccount) return

    clearMessages()

    const amount = Number(paymentForm.amount)

    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid repayment amount.')
      return
    }

    if (amount > outstanding) {
      setError(`The repayment cannot exceed the outstanding balance of ${money(outstanding)}.`)
      return
    }

    if (paymentForm.method === 'MPESA' && !paymentForm.reference_id.trim()) {
      setError('Enter the M-Pesa transaction reference.')
      return
    }

    setSaving(true)

    try {
      const description =
        paymentForm.description.trim() ||
        `Credit repayment by ${paymentForm.method}`

      await recordCreditPayment(selectedAccount.id, {
        amount,
        description: `${description} (${paymentForm.method})`,
        idempotency_key: makeIdempotencyKey(),
        reference_type: paymentForm.method,
        ...(paymentForm.reference_id.trim()
          ? { reference_id: paymentForm.reference_id.trim() }
          : {}),
      })

      await refreshLedger(selectedAccount.id)
      await refreshAccounts(selectedAccount.id)

      setShowPayment(false)
      setPaymentForm({
        amount: '',
        method: 'CASH',
        reference_id: '',
        description: '',
      })
      setSuccess('Repayment recorded successfully.')
    } catch (err) {
      setError(getCreditErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-red-100 p-3 text-red-600">
              <Wallet size={25} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Credit Accounts</h1>
              <p className="text-sm text-slate-500">
                Customer credit limits, balances, repayments and account history
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className={`${buttonClass} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                clearMessages()
                setShowCreate(true)
              }}
              className={`${buttonClass} bg-red-600 text-white hover:bg-red-700`}
            >
              <Plus size={17} />
              New Credit Account
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span className="whitespace-pre-line">{error}</span>
        </div>
      )}

      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Credit accounts</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{accounts.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Selected account outstanding</p>
          <p className="mt-2 text-2xl font-bold text-red-600">{money(outstanding)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Total invoiced</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{money(totalInvoiced)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Total repaid</p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">{money(totalPaid)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4">
            <h2 className="font-bold text-slate-900">Customer accounts</h2>
            <div className="relative mt-3">
              <Search size={17} className="absolute left-3 top-3 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, phone or account..."
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>

          <div className="max-h-[650px] overflow-y-auto">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-500">Loading accounts...</p>
            ) : filteredAccounts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No credit accounts found.
              </div>
            ) : (
              filteredAccounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => {
                    clearMessages()
                    setSelectedId(String(account.id))
                  }}
                  className={`w-full border-b border-slate-100 p-4 text-left transition hover:bg-slate-50 ${
                    String(selectedId) === String(account.id)
                      ? 'border-l-4 border-l-red-600 bg-red-50'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {account.customer_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {account.account_number}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {account.customer_phone}
                      </p>
                    </div>
                    <StatusBadge status={account.status} />
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="space-y-5 xl:col-span-2">
          {!selectedAccount ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <CreditCard className="mx-auto mb-3 text-slate-400" size={35} />
              <h2 className="font-semibold text-slate-800">Select a credit account</h2>
              <p className="mt-1 text-sm text-slate-500">
                Choose an account to view its balance and ledger.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col justify-between gap-4 md:flex-row">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold text-slate-900">
                        {selectedAccount.customer_name}
                      </h2>
                      <StatusBadge status={selectedAccount.status} />
                    </div>
                    <p className="mt-1 text-sm text-slate-500">
                      Account: {selectedAccount.account_number}
                    </p>
                    <p className="text-sm text-slate-500">
                      Phone: {selectedAccount.customer_phone}
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      Payment terms: {selectedAccount.payment_terms_days} days
                    </p>
                  </div>

                  <div className="flex flex-wrap items-start gap-2">
                    {canManage && selectedAccount.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleAccountAction('approve')}
                        className={`${buttonClass} bg-emerald-600 text-white hover:bg-emerald-700`}
                      >
                        <CheckCircle size={16} />
                        Approve
                      </button>
                    )}

                    {canManage && selectedAccount.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleAccountAction('suspend')}
                        className={`${buttonClass} bg-amber-100 text-amber-800 hover:bg-amber-200`}
                      >
                        <Ban size={16} />
                        Suspend
                      </button>
                    )}

                    {canManage && !['CLOSED', 'PENDING'].includes(selectedAccount.status) && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleAccountAction('close')}
                        className={`${buttonClass} bg-slate-200 text-slate-700 hover:bg-slate-300`}
                      >
                        <XCircle size={16} />
                        Close
                      </button>
                    )}

                    {canRecordPayment && selectedAccount.status === 'ACTIVE' && outstanding > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearMessages()
                          setShowPayment(true)
                        }}
                        className={`${buttonClass} bg-red-600 text-white hover:bg-red-700`}
                      >
                        <ArrowDownCircle size={16} />
                        Record Repayment
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Outstanding balance</p>
                    <p className="mt-1 text-lg font-bold text-red-600">{money(outstanding)}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Credit limit</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {selectedAccount.is_unlimited
                        ? 'Unlimited'
                        : money(selectedAccount.credit_limit)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Available credit</p>
                    <p className="mt-1 text-lg font-bold text-emerald-700">
                      {availableCredit === null ? 'Unlimited' : money(availableCredit)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-200 p-5">
                  <div>
                    <h2 className="font-bold text-slate-900">Account ledger</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Charges and repayments recorded by the backend
                    </p>
                  </div>
                  <ReceiptText className="text-slate-400" size={22} />
                </div>

                {ledgerLoading ? (
                  <p className="p-8 text-center text-sm text-slate-500">Loading ledger...</p>
                ) : ledger.length === 0 ? (
                  <div className="p-10 text-center">
                    <Clock className="mx-auto mb-3 text-slate-300" size={32} />
                    <p className="font-semibold text-slate-700">No ledger entries yet</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Charges and repayments will appear here when recorded.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[650px] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-5 py-3">Date</th>
                          <th className="px-5 py-3">Description</th>
                          <th className="px-5 py-3">Type</th>
                          <th className="px-5 py-3 text-right">Amount</th>
                          <th className="px-5 py-3">Recorded by</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ledger.map((entry) => (
                          <tr key={entry.id}>
                            <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                              {new Date(entry.created_at).toLocaleString('en-KE')}
                            </td>
                            <td className="px-5 py-4 text-slate-800">
                              <p>{entry.description}</p>
                              {entry.reference_id && (
                                <p className="mt-1 text-xs text-slate-500">
                                  Ref: {entry.reference_id}
                                </p>
                              )}
                            </td>
                            <td className="px-5 py-4">
                              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                                entry.entry_type === 'CHARGE'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {entry.entry_type}
                              </span>
                            </td>
                            <td className={`whitespace-nowrap px-5 py-4 text-right font-bold ${
                              entry.entry_type === 'CHARGE'
                                ? 'text-red-600'
                                : 'text-emerald-700'
                            }`}>
                              {entry.entry_type === 'CHARGE' ? '+' : '-'}
                              {money(entry.amount)}
                            </td>
                            <td className="px-5 py-4 text-slate-600">
                              {entry.created_by_name || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
          <form
            onSubmit={handleCreateAccount}
            className="my-8 w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Create credit account</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Register the customer and create their account.
                </p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-700">
                <XCircle size={23} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Customer full name
                <input
                  required
                  className={`${inputClass} mt-1`}
                  value={accountForm.full_name}
                  onChange={(e) => setAccountForm({ ...accountForm, full_name: e.target.value })}
                />
              </label>

              <label className="text-sm font-medium text-slate-700">
                Phone number
                <input
                  required
                  className={`${inputClass} mt-1`}
                  placeholder="07XXXXXXXX"
                  value={accountForm.phone_number}
                  onChange={(e) => setAccountForm({ ...accountForm, phone_number: e.target.value })}
                />
              </label>

              <label className="text-sm font-medium text-slate-700">
                Email (optional)
                <input
                  type="email"
                  className={`${inputClass} mt-1`}
                  value={accountForm.email}
                  onChange={(e) => setAccountForm({ ...accountForm, email: e.target.value })}
                />
              </label>

              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Account number
                <input
                  required
                  className={`${inputClass} mt-1`}
                  placeholder="e.g. NC-CREDIT-001"
                  value={accountForm.account_number}
                  onChange={(e) => setAccountForm({ ...accountForm, account_number: e.target.value })}
                />
              </label>

              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={accountForm.unlimited}
                  onChange={(e) => setAccountForm({ ...accountForm, unlimited: e.target.checked })}
                  className="h-4 w-4 accent-red-600"
                />
                Unlimited credit
              </label>

              {!accountForm.unlimited && (
                <label className="text-sm font-medium text-slate-700">
                  Credit limit (KES)
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    className={`${inputClass} mt-1`}
                    value={accountForm.credit_limit}
                    onChange={(e) => setAccountForm({ ...accountForm, credit_limit: e.target.value })}
                  />
                </label>
              )}

              <label className="text-sm font-medium text-slate-700">
                Payment terms (days)
                <input
                  required
                  type="number"
                  min="1"
                  className={`${inputClass} mt-1`}
                  value={accountForm.payment_terms_days}
                  onChange={(e) => setAccountForm({ ...accountForm, payment_terms_days: e.target.value })}
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowCreate(false)} className={`${buttonClass} border border-slate-300 text-slate-700`}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={`${buttonClass} bg-red-600 text-white hover:bg-red-700`}>
                {saving ? 'Creating...' : 'Create account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showPayment && selectedAccount && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
          <form
            onSubmit={handlePayment}
            className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Record repayment</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedAccount.customer_name}</p>
              </div>
              <button type="button" onClick={() => setShowPayment(false)} className="text-slate-400 hover:text-slate-700">
                <XCircle size={23} />
              </button>
            </div>

            <div className="mb-4 rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-500">Current outstanding balance</p>
              <p className="mt-1 text-xl font-bold text-red-600">{money(outstanding)}</p>
            </div>

            <div className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Repayment amount (KES)
                <input
                  required
                  type="number"
                  min="0.01"
                  max={outstanding}
                  step="0.01"
                  className={`${inputClass} mt-1`}
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                />
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Payment method
                <select
                  className={`${inputClass} mt-1`}
                  value={paymentForm.method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value, reference_id: '' })}
                >
                  <option value="CASH">Cash</option>
                  <option value="MPESA">M-Pesa</option>
                </select>
              </label>

              {paymentForm.method === 'MPESA' && (
                <label className="block text-sm font-medium text-slate-700">
                  M-Pesa transaction reference
                  <input
                    required
                    className={`${inputClass} mt-1`}
                    placeholder="e.g. QAB12XYZ34"
                    value={paymentForm.reference_id}
                    onChange={(e) => setPaymentForm({ ...paymentForm, reference_id: e.target.value.toUpperCase() })}
                  />
                </label>
              )}

              <label className="block text-sm font-medium text-slate-700">
                Description (optional)
                <input
                  className={`${inputClass} mt-1`}
                  placeholder="Repayment details"
                  value={paymentForm.description}
                  onChange={(e) => setPaymentForm({ ...paymentForm, description: e.target.value })}
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowPayment(false)} className={`${buttonClass} border border-slate-300 text-slate-700`}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={`${buttonClass} bg-emerald-600 text-white hover:bg-emerald-700`}>
                {saving ? 'Recording...' : 'Record repayment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
