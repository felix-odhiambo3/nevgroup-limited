
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  RefreshCw,
  Search,
  Wallet,
  Clock,
  X,
  FileText,
} from 'lucide-react'

import { getInvoices } from '../api/payments'
import MakePaymentModal from '../components/payments/MakePaymentModal'

function formatMoney(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function getInvoiceRows(data) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.invoices)) return data.invoices
  return []
}

function getOutstandingBalance(invoice) {
  const summary = invoice?.payment_summary || {}

  const balance =
    summary.outstanding_balance ??
    summary.outstanding_amount ??
    summary.balance_due ??
    summary.balance

  if (balance !== undefined && balance !== null) {
    return Math.max(0, Number(balance))
  }

  const paid = Number(
    summary.paid_amount ??
    summary.total_paid ??
    summary.amount_paid ??
    invoice?.paid_amount ??
    0
  )

  return Math.max(0, Number(invoice?.total_amount || 0) - paid)
}

function formatDate(value) {
  if (!value) return '—'

  return new Date(value).toLocaleString('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function getErrorMessage(error) {
  const data = error.response?.data

  if (typeof data?.detail === 'string') return data.detail
  if (typeof data === 'string') return data

  return 'Unable to load invoices. Please try again.'
}

function isCreditInvoice(invoice) {
  const status = String(invoice?.status || '').toLowerCase()
  const paymentType = String(
    invoice?.payment_type ||
    invoice?.payment_method ||
    invoice?.payment_mode ||
    ''
  ).toLowerCase()

  return (
    status === 'credit' ||
    paymentType === 'credit' ||
    invoice?.is_credit === true
  )
}

function InvoiceDetails({ invoice }) {
  const summary = invoice?.payment_summary || {}

  const vehicleRegistration =
    invoice?.vehicle_registration ||
    invoice?.vehicle_reg ||
    invoice?.registration_number ||
    invoice?.vehicle?.registration_number ||
    invoice?.vehicle?.registration ||
    '—'

  const services = invoice?.services || invoice?.invoice_lines || []

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-slate-50 p-5">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Invoice number
        </p>
        <p className="mt-2 text-2xl font-black text-slate-900">
          {invoice.invoice_number || `Invoice #${invoice.id}`}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Customer</p>
          <p className="mt-1 font-bold text-slate-900">
            {invoice.customer_name || 'Walk-in customer'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {invoice.customer_phone || 'No phone number'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Vehicle registration</p>
          <p className="mt-1 font-bold text-slate-900">
            {vehicleRegistration}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Branch</p>
          <p className="mt-1 font-bold text-slate-900">
            {invoice.branch_name || '—'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Invoice date</p>
          <p className="mt-1 font-bold text-slate-900">
            {formatDate(invoice.issued_at || invoice.created_at)}
          </p>
        </div>
      </div>

      {Array.isArray(services) && services.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="mb-3 text-sm font-bold text-slate-900">
            Services
          </p>
          <div className="space-y-2">
            {services.map((service, index) => (
              <div
                key={service.id || index}
                className="flex justify-between gap-3 text-sm"
              >
                <span className="text-slate-600">
                  {service.service_name ||
                    service.description ||
                    service.name ||
                    'Service'}
                </span>
                <span className="font-semibold text-slate-900">
                  {formatMoney(
                    service.line_total ??
                    service.total_amount ??
                    service.amount ??
                    0
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-sm text-slate-500">Invoice total</p>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {formatMoney(invoice.total_amount)}
          </p>
        </div>

        <div className="rounded-xl border-2 border-red-200 bg-red-50 p-4">
          <p className="text-sm font-semibold text-red-700">
            Outstanding balance
          </p>
          <p className="mt-2 text-2xl font-black text-red-700">
            {formatMoney(getOutstandingBalance(invoice))}
          </p>
        </div>
      </div>
    </div>
  )
}

export default function MakePaymentPage() {
  const location = useLocation()
  const navigate = useNavigate()

  const requestedInvoiceId =
    location.state?.autoOpenInvoiceId ??
    location.state?.invoiceId

  const isAutomaticHandoff =
    requestedInvoiceId !== undefined &&
    requestedInvoiceId !== null

  const [invoices, setInvoices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [paymentInvoice, setPaymentInvoice] = useState(null)
  const [handoffResolved, setHandoffResolved] = useState(false)

  const loadInvoices = useCallback(async () => {
    try {
      setLoading(true)
      setError('')

      const data = await getInvoices()
      setInvoices(getInvoiceRows(data))
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadInvoices()
  }, [loadInvoices])

  const outstandingInvoices = useMemo(() => {
    return invoices.filter((invoice) => {
      return (
        getOutstandingBalance(invoice) > 0 &&
        !isCreditInvoice(invoice) &&
        !['draft', 'void'].includes(
          String(invoice.status || '').toLowerCase()
        )
      )
    })
  }, [invoices])

  useEffect(() => {
    if (!isAutomaticHandoff || loading) return

    const invoice = invoices.find(
      (item) => String(item.id) === String(requestedInvoiceId)
    )

    if (!invoice) {
      if (invoices.length > 0) {
        setError(
          `Invoice #${requestedInvoiceId} was not found in the invoice records.`
        )
        setHandoffResolved(true)
      }
      return
    }

    if (isCreditInvoice(invoice)) {
      setSelectedInvoice(null)
      setError(
        'This is a credit invoice. It must be settled through the credit account, not ordinary cash or M-PESA payment.'
      )
      setHandoffResolved(true)
      return
    }

    if (getOutstandingBalance(invoice) <= 0) {
      setSelectedInvoice(null)
      setError('This invoice has no outstanding balance.')
      setHandoffResolved(true)
      return
    }

    setSelectedInvoice(invoice)
    setHandoffResolved(true)
    setError('')
  }, [isAutomaticHandoff, requestedInvoiceId, loading, invoices])

  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return outstandingInvoices

    return outstandingInvoices.filter((invoice) => {
      return [
        invoice.invoice_number,
        invoice.customer_name,
        invoice.customer_phone,
        invoice.branch_name,
      ].some((value) =>
        String(value || '').toLowerCase().includes(query)
      )
    })
  }, [outstandingInvoices, search])

  const totalOutstanding = outstandingInvoices.reduce(
    (total, invoice) => total + getOutstandingBalance(invoice),
    0
  )

  const handlePayLater = () => {
    setSelectedInvoice(null)

    // Clear the handoff state so the full-screen prompt does not reopen.
    navigate(location.pathname, {
      replace: true,
      state: {},
    })
  }

  const handlePaymentSuccess = async () => {
    setPaymentInvoice(null)
    setSelectedInvoice(null)
    navigate(location.pathname, {
      replace: true,
      state: {},
    })
    await loadInvoices()
  }

  // Full-screen handoff: hide the normal invoice list completely.
  if (isAutomaticHandoff && !handoffResolved) {
    return (
      <div className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center bg-white p-6">
        <div className="text-center">
          <RefreshCw className="mx-auto animate-spin text-red-600" size={36} />
          <p className="mt-4 font-semibold text-slate-700">
            Loading the completed visit invoice...
          </p>
        </div>
      </div>
    )
  }

  if (isAutomaticHandoff && selectedInvoice) {
    return (
      <div className="fixed inset-0 z-[100] min-h-screen overflow-y-auto bg-slate-100">
        <div className="min-h-screen">
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 shadow-sm sm:px-8">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-red-100 p-3 text-red-600">
                <FileText size={24} />
              </div>
              <div>
                <h1 className="text-lg font-black text-slate-900 sm:text-xl">
                  Visit Completed
                </h1>
                <p className="text-xs text-slate-500">
                  Review the generated invoice and choose how to proceed
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handlePayLater}
              className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              title="Pay later"
            >
              <X size={22} />
            </button>
          </header>

          <main className="mx-auto max-w-4xl px-4 py-6 sm:px-8 sm:py-10">
            <div className="mb-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-700">
                <FileText size={30} />
              </div>

              <h2 className="mt-4 text-2xl font-black text-slate-900">
                Invoice Ready
              </h2>

              <p className="mt-2 text-sm text-slate-500">
                This is the invoice generated for the visit you just completed.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
              <InvoiceDetails invoice={selectedInvoice} />
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPaymentInvoice(selectedInvoice)}
                className="flex min-h-16 items-center justify-center gap-3 rounded-2xl bg-red-600 px-6 py-4 text-lg font-black text-white shadow-lg hover:bg-red-700"
              >
                <Wallet size={22} />
                PAY NOW
              </button>

              <button
                type="button"
                onClick={handlePayLater}
                className="flex min-h-16 items-center justify-center gap-3 rounded-2xl border-2 border-slate-300 bg-white px-6 py-4 text-lg font-bold text-slate-700 hover:bg-slate-50"
              >
                <Clock size={22} />
                PAY LATER
              </button>
            </div>

            <p className="mt-4 text-center text-xs text-slate-500">
              Choosing Pay Later leaves this invoice outstanding. No cash or
              M-PESA collection will be recorded.
            </p>
          </main>
        </div>

        {paymentInvoice && (
          <MakePaymentModal
            invoice={paymentInvoice}
            onClose={() => setPaymentInvoice(null)}
            onSuccess={handlePaymentSuccess}
          />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Make Payment
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Record cash, M-PESA, or split payments against outstanding invoices.
          </p>
        </div>

        <button
          type="button"
          onClick={loadInvoices}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={loading ? 'animate-spin' : ''}
          />
          Refresh
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Invoices awaiting payment</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {outstandingInvoices.length}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total outstanding</p>
          <p className="mt-2 text-2xl font-bold text-red-600">
            {formatMoney(totalOutstanding)}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="relative">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search invoice, customer, phone, or branch..."
            className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-4 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
          <Wallet size={18} className="text-red-600" />
          <h2 className="font-semibold text-slate-900">
            Outstanding invoices
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-4">Invoice</th>
                <th className="px-5 py-4">Customer</th>
                <th className="px-5 py-4">Branch</th>
                <th className="px-5 py-4">Date</th>
                <th className="px-5 py-4 text-right">Invoice total</th>
                <th className="px-5 py-4 text-right">Outstanding</th>
                <th className="px-5 py-4 text-right">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-5 py-12 text-center text-slate-500">
                    Loading outstanding invoices...
                  </td>
                </tr>
              ) : filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-5 py-12 text-center text-slate-500">
                    {outstandingInvoices.length === 0
                      ? 'There are no outstanding invoices.'
                      : 'No invoices match your search.'}
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-slate-50">
                    <td className="px-5 py-4 font-semibold text-slate-900">
                      {invoice.invoice_number || `Invoice #${invoice.id}`}
                    </td>

                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-800">
                        {invoice.customer_name || 'Walk-in customer'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {invoice.customer_phone || 'No phone number'}
                      </p>
                    </td>

                    <td className="px-5 py-4 text-slate-600">
                      {invoice.branch_name || '—'}
                    </td>

                    <td className="px-5 py-4 text-slate-600">
                      {formatDate(invoice.issued_at || invoice.created_at)}
                    </td>

                    <td className="px-5 py-4 text-right font-medium">
                      {formatMoney(invoice.total_amount)}
                    </td>

                    <td className="px-5 py-4 text-right font-bold text-red-600">
                      {formatMoney(getOutstandingBalance(invoice))}
                    </td>

                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPaymentInvoice(invoice)}
                        className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        <Wallet size={14} />
                        Make Payment
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {paymentInvoice && (
        <MakePaymentModal
          invoice={paymentInvoice}
          onClose={() => setPaymentInvoice(null)}
          onSuccess={async () => {
            setPaymentInvoice(null)
            await loadInvoices()
          }}
        />
      )}
    </div>
  )
}
