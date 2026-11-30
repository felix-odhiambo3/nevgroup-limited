
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus,
  Trash2,
  RefreshCw,
  Loader2,
  History,
  UserPlus,
  Search,
  X,
  Check,
  Clock,
} from 'lucide-react'

import {
  getVisitServices,
  addVisitService,
  removeVisitService,
  getServiceAssignments,
  assignStaff,
} from '../api/visits'

import { getServices } from '../api/services'

const getErrorMessage = (error) => {
  const data = error?.response?.data

  if (typeof data === 'string') return data
  if (data?.detail) return data.detail

  if (data && typeof data === 'object') {
    return Object.entries(data)
      .map(([field, messages]) => {
        const message = Array.isArray(messages)
          ? messages.join(' ')
          : String(messages)

        return `${field}: ${message}`
      })
      .join(' ')
  }

  return error?.message || 'An unexpected error occurred.'
}

const getExpectedRole = (category) => {
  const value = String(category || '').toUpperCase()

  if (value === 'CAR_WASH') return 'CLEANER'
  if (value === 'DETAILING') return 'DETAILER'

  return null
}

const getStaffName = (member) => {
  if (member.full_name) return member.full_name
  if (member.name) return member.name

  const first = member.first_name || member.user?.first_name || ''
  const last = member.last_name || member.user?.last_name || ''

  return `${first} ${last}`.trim() || member.username || 'Employee'
}

const formatDateTime = (value) => {
  if (!value) return 'Not recorded'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not recorded'

  return date.toLocaleString()
}

const canRemoveService = (item, userId) => {
  if (!userId || Number(item.added_by) !== Number(userId)) {
    return false
  }

  const addedAt = new Date(item.added_at).getTime()

  if (!Number.isFinite(addedAt)) return false

  return Date.now() < addedAt + (20 * 60 * 1000)
}

export default function VisitServicesManager({
  visitId,
  currentUserId,
  staff = [],
  onAssignmentsChanged,
}) {
  const [visitServices, setVisitServices] = useState([])
  const [catalogue, setCatalogue] = useState([])
  const [assignments, setAssignments] = useState({})
  const [drafts, setDrafts] = useState({})

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [servicePrice, setServicePrice] = useState('')
  const [zeroPriceReason, setZeroPriceReason] = useState('')

  const [removalReasons, setRemovalReasons] = useState({})

  const [selector, setSelector] = useState(null)
  const [selectorSearch, setSelectorSearch] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyServiceId, setBusyServiceId] = useState(null)

  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [serviceResult, catalogueResult] = await Promise.all([
        getVisitServices(visitId),
        getServices(),
      ])

      const rows = Array.isArray(serviceResult) ? serviceResult : []
      const available = Array.isArray(catalogueResult)
        ? catalogueResult
        : []

      setVisitServices(rows)
      setCatalogue(available.filter((item) => item.is_active !== false))

      const activeRows = rows.filter((item) => !item.is_removed)

      const assignmentResults = await Promise.all(
        activeRows.map(async (item) => {
          const result = await getServiceAssignments(visitId, item.id)

          return [
            item.id,
            Array.isArray(result) ? result : [],
          ]
        })
      )

      setAssignments(Object.fromEntries(assignmentResults))
    } catch (loadError) {
      setError(getErrorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [visitId])

  useEffect(() => {
    loadData()
  }, [loadData])

  const activeServices = visitServices.filter(
    (item) => !item.is_removed
  )

  const removedServices = visitServices.filter(
    (item) => item.is_removed
  )

  const selectedCatalogueService = catalogue.find(
    (item) => Number(item.id) === Number(selectedServiceId)
  )

  const supervisorSetPricing =
    selectedCatalogueService?.pricing_mode === 'SUPERVISOR_SET'

  const openSelector = (type, serviceId = null) => {
    setSelector({ type, serviceId })
    setSelectorSearch('')
  }

  const closeSelector = () => {
    setSelector(null)
    setSelectorSearch('')
  }

  const filteredCatalogue = useMemo(() => {
    const query = selectorSearch.trim().toLowerCase()

    if (!query) return catalogue

    return catalogue.filter((service) =>
      `${service.name || ''} ${service.code || ''}`
        .toLowerCase()
        .includes(query)
    )
  }, [catalogue, selectorSearch])

  const selectorStaff = useMemo(() => {
    if (selector?.type !== 'staff') return []

    const item = activeServices.find(
      (service) => Number(service.id) === Number(selector.serviceId)
    )

    const expectedRole = getExpectedRole(item?.service_category)

    const eligible = staff.filter(
      (member) =>
        member.role === expectedRole &&
        member.employment_status === 'ACTIVE' &&
        !member.is_archived
    )

    const query = selectorSearch.trim().toLowerCase()

    if (!query) return eligible

    return eligible.filter((member) =>
      `${getStaffName(member)} ${member.staff_number || ''}`
        .toLowerCase()
        .includes(query)
    )
  }, [selector, selectorSearch, staff, activeServices])

  const chooseService = (service) => {
    setSelectedServiceId(String(service.id))
    setServicePrice('')
    setZeroPriceReason('')
    closeSelector()
  }

  const chooseStaff = (member) => {
    updateDraft(selector.serviceId, 'staffId', String(member.id))
    closeSelector()
  }

  const handleAddService = async () => {
    if (!selectedServiceId) {
      setError('Select a service first.')
      return
    }

    if (
      supervisorSetPricing &&
      (
        servicePrice === '' ||
        !Number.isFinite(Number(servicePrice)) ||
        Number(servicePrice) < 0
      )
    ) {
      setError('Enter a valid service price.')
      return
    }

    if (
      supervisorSetPricing &&
      Number(servicePrice) === 0 &&
      zeroPriceReason.trim().length < 3
    ) {
      setError('A reason is required for a zero-price service.')
      return
    }

    const payload = {
      service: Number(selectedServiceId),
    }

    if (supervisorSetPricing) {
      payload.price = Number(servicePrice)

      if (Number(servicePrice) === 0) {
        payload.zero_price_reason = zeroPriceReason.trim()
      }
    }

    setSaving(true)
    setError('')
    setSuccess('')

    try {
      await addVisitService(visitId, payload)

      setSelectedServiceId('')
      setServicePrice('')
      setZeroPriceReason('')

      await loadData()

      setSuccess('Service added successfully.')
      onAssignmentsChanged?.()
    } catch (actionError) {
      setError(getErrorMessage(actionError))
    } finally {
      setSaving(false)
    }
  }

  const updateDraft = (serviceId, field, value) => {
    setDrafts((current) => ({
      ...current,
      [serviceId]: {
        ...current[serviceId],
        [field]: value,
      },
    }))
  }

  const handleAssignStaff = async (visitService) => {
    const draft = drafts[visitService.id] || {}

    if (!draft.staffId) {
      setError('Select an employee to assign.')
      return
    }

    setBusyServiceId(visitService.id)
    setError('')
    setSuccess('')

    try {
      await assignStaff(
        visitId,
        visitService.id,
        Number(draft.staffId)
      )

      const updated = await getServiceAssignments(
        visitId,
        visitService.id
      )

      setAssignments((current) => ({
        ...current,
        [visitService.id]: updated,
      }))

      setDrafts((current) => ({
        ...current,
        [visitService.id]: {
          staffId: '',
        },
      }))

      setSuccess('Employee assigned successfully.')
      onAssignmentsChanged?.()
    } catch (actionError) {
      setError(getErrorMessage(actionError))
    } finally {
      setBusyServiceId(null)
    }
  }

  const handleRemoveService = async (item) => {
    const reason = removalReasons[item.id]?.trim() || ''

    if (reason.length < 3) {
      setError('Enter a reason of at least 3 characters.')
      return
    }

    if (!canRemoveService(item, currentUserId)) {
      setError(
        'Only the supervisor who added this service can remove it within 20 minutes.'
      )
      return
    }

    setBusyServiceId(item.id)
    setError('')
    setSuccess('')

    try {
      await removeVisitService(visitId, item.id, reason)

      await loadData()

      setSuccess(
        'Service removed. Its unfinished active employee assignments were also removed.'
      )

      onAssignmentsChanged?.()
    } catch (actionError) {
      setError(getErrorMessage(actionError))
    } finally {
      setBusyServiceId(null)
    }
  }

  const renderAssignments = (item) => {
    const rows = assignments[item.id] || []
    const expectedRole = getExpectedRole(item.service_category)
    const draft = drafts[item.id] || {}

    const eligibleStaff = staff.filter(
      (member) =>
        member.role === expectedRole &&
        member.employment_status === 'ACTIVE' &&
        !member.is_archived
    )

    const selectedStaff = eligibleStaff.find(
      (member) => Number(member.id) === Number(draft.staffId)
    )

    return (
      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Employee assignments
          </h5>
          <span className="rounded-full bg-white px-2 py-1 text-xs text-slate-600">
            {rows.length}
          </span>
        </div>

        {rows.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No employees assigned yet.
          </p>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {rows.map((assignment) => (
              <div
                key={assignment.id}
                className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-800">
                    {assignment.staff_name || 'Employee'}
                  </p>
                  {assignment.staff_number && (
                    <p className="text-[11px] text-slate-500">
                      {assignment.staff_number}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-[11px] font-medium text-slate-600">
                    {assignment.shift_display || assignment.shift || 'Shift pending'}
                  </p>
                  <p className={`text-[11px] ${
                    assignment.is_completed
                      ? 'text-green-700'
                      : assignment.is_active
                        ? 'text-blue-700'
                        : 'text-slate-500'
                  }`}>
                    {assignment.is_completed
                      ? 'Completed'
                      : assignment.is_active
                        ? 'Active'
                        : 'Removed'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {expectedRole ? (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <button
              type="button"
              onClick={() => openSelector('staff', item.id)}
              disabled={busyServiceId === item.id || eligibleStaff.length === 0}
              className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <span className="truncate">
                {selectedStaff
                  ? `${getStaffName(selectedStaff)}${selectedStaff.staff_number ? ` (${selectedStaff.staff_number})` : ''}`
                  : 'Search and select employee'}
              </span>
              <Search size={15} className="shrink-0 text-slate-500" />
            </button>

            <button
              type="button"
              onClick={() => handleAssignStaff(item)}
              disabled={
                busyServiceId === item.id ||
                !draft.staffId
              }
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busyServiceId === item.id ? (
                <Loader2 size={15} className="mr-2 animate-spin" />
              ) : (
                <UserPlus size={15} className="mr-2" />
              )}
              Assign
            </button>
          </div>
        ) : (
          <p className="mt-2 text-xs text-amber-700">
            This service category does not support employee assignment.
          </p>
        )}

        {expectedRole && eligibleStaff.length === 0 && (
          <p className="mt-2 text-xs text-amber-700">
            No eligible active employees are available in this branch.
          </p>
        )}

        <p className="mt-2 text-[11px] text-slate-500">
          Employee shift is determined automatically from their assigned shift.
        </p>
      </div>
    )
  }

  return (
    <section className="mt-4 rounded-xl border border-emerald-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-semibold text-slate-900">
            Visit services
          </h4>
          <p className="text-xs text-slate-500">
            Add services and manage employee assignments.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw
            size={14}
            className={loading ? 'animate-spin' : ''}
          />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X size={14} />
          </button>
        </div>
      )}

      {success && (
        <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-green-200 bg-green-50 p-2.5 text-xs text-green-700">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess('')}>
            <X size={14} />
          </button>
        </div>
      )}

      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h5 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Add a service
          </h5>
          <span className="text-xs text-slate-500">
            {catalogue.length} available
          </span>
        </div>

        <div className="grid grid-cols-1 items-start gap-2 md:grid-cols-2">
          <button
            type="button"
            onClick={() => openSelector('service')}
            className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-sm hover:bg-slate-50"
          >
            <span className="truncate">
              {selectedCatalogueService
                ? `${selectedCatalogueService.name}${selectedCatalogueService.code ? ` (${selectedCatalogueService.code})` : ''}`
                : 'Search and select service'}
            </span>
            <Search size={15} className="shrink-0 text-slate-500" />
          </button>

          {supervisorSetPricing ? (
            <input
              type="number"
              min="0"
              step="0.01"
              value={servicePrice}
              onChange={(event) => setServicePrice(event.target.value)}
              placeholder="Service price (KES)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
            />
          ) : (
            <div className="flex min-h-[40px] items-center rounded-lg border border-dashed border-slate-300 px-3 text-xs text-slate-500">
              {selectedCatalogueService
                ? 'Price determined by service pricing rules'
                : 'Select a service to see pricing requirements'}
            </div>
          )}

          {supervisorSetPricing &&
            servicePrice !== '' &&
            Number(servicePrice) === 0 && (
              <textarea
                rows={2}
                value={zeroPriceReason}
                onChange={(event) => setZeroPriceReason(event.target.value)}
                placeholder="Reason for zero-price service"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm md:col-span-2"
              />
            )}

          <button
            type="button"
            onClick={handleAddService}
            disabled={saving || !selectedServiceId}
            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 md:col-span-2"
          >
            {saving ? (
              <Loader2 size={15} className="mr-2 animate-spin" />
            ) : (
              <Plus size={15} className="mr-2" />
            )}
            Add service to visit
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-600">
          <Loader2 size={17} className="animate-spin" />
          Loading visit services...
        </div>
      ) : (
        <>
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h5 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Active services
              </h5>
              <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
                {activeServices.length}
              </span>
            </div>

            {activeServices.length === 0 && (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                No active services recorded for this visit.
              </p>
            )}

            <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
              {activeServices.map((item) => {
                const removable = canRemoveService(item, currentUserId)

                return (
                  <article
                    key={item.id}
                    className="min-w-0 rounded-lg border border-slate-200 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {item.service_name}
                        </p>

                        <p className="mt-1 text-[11px] text-slate-500">
                          Added by {item.added_by_name || 'Unknown'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTime(item.added_at)}
                        </p>

                        <p className="mt-1 text-sm font-semibold text-slate-700">
                          KES {Number(item.price || 0).toLocaleString()}
                        </p>
                      </div>

                      {removable && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">
                          <Clock size={11} />
                          Removal window
                        </span>
                      )}
                    </div>

                    {removable && (
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                        <input
                          value={removalReasons[item.id] || ''}
                          onChange={(event) =>
                            setRemovalReasons((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                          placeholder="Reason for removing service"
                          className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                        />

                        <button
                          type="button"
                          onClick={() => handleRemoveService(item)}
                          disabled={
                            busyServiceId === item.id ||
                            (removalReasons[item.id] || '').trim().length < 3
                          }
                          className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          {busyServiceId === item.id ? (
                            <Loader2 size={14} className="mr-1 animate-spin" />
                          ) : (
                            <Trash2 size={14} className="mr-1" />
                          )}
                          Remove
                        </button>
                      </div>
                    )}

                    {!removable && (
                      <p className="mt-2 text-[11px] text-slate-500">
                        Removal is restricted to the supervisor who added this service, within 20 minutes.
                      </p>
                    )}

                    {renderAssignments(item)}
                  </article>
                )
              })}
            </div>
          </div>

          {removedServices.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <h5 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                <History size={15} />
                Removed service history ({removedServices.length})
              </h5>

              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {removedServices.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-red-100 bg-red-50/50 p-3"
                  >
                    <p className="text-sm font-semibold text-slate-800">
                      {item.service_name}
                    </p>

                    <p className="mt-1 text-[11px] text-slate-500">
                      Added by {item.added_by_name || 'Unknown'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatDateTime(item.added_at)}
                    </p>

                    <p className="mt-1 text-xs font-medium text-red-700">
                      Removed from this visit
                    </p>

                    {item.removal_reason && (
                      <p className="mt-1 text-xs text-slate-600">
                        Reason: {item.removal_reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {selector && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-3"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeSelector()
            }
          }}
        >
          <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {selector.type === 'service'
                    ? 'Select a service'
                    : 'Select an employee'}
                </h3>
                <p className="text-xs text-slate-500">
                  Search and select one item
                </p>
              </div>

              <button
                type="button"
                onClick={closeSelector}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close selector"
              >
                <X size={18} />
              </button>
            </div>

            <div className="border-b border-slate-100 p-3">
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3">
                <Search size={16} className="shrink-0 text-slate-400" />
                <input
                  autoFocus
                  value={selectorSearch}
                  onChange={(event) => setSelectorSearch(event.target.value)}
                  placeholder={
                    selector.type === 'service'
                      ? 'Search service name or code'
                      : 'Search employee name or staff number'
                  }
                  className="w-full border-0 py-2.5 text-sm outline-none focus:ring-0"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {selector.type === 'service' && (
                <>
                  {filteredCatalogue.length === 0 ? (
                    <p className="p-4 text-center text-sm text-slate-500">
                      No matching services found.
                    </p>
                  ) : (
                    filteredCatalogue.map((service) => (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => chooseService(service)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left hover:bg-emerald-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-800">
                            {service.name}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {service.code || service.category || 'Service'}
                          </span>
                        </span>
                        {Number(selectedServiceId) === Number(service.id) && (
                          <Check size={17} className="shrink-0 text-emerald-600" />
                        )}
                      </button>
                    ))
                  )}
                </>
              )}

              {selector.type === 'staff' && (
                <>
                  {selectorStaff.length === 0 ? (
                    <p className="p-4 text-center text-sm text-slate-500">
                      No matching eligible employees found.
                    </p>
                  ) : (
                    selectorStaff.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => chooseStaff(member)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left hover:bg-blue-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-800">
                            {getStaffName(member)}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {member.staff_number || member.role || 'Employee'}
                          </span>
                        </span>
                        {Number(drafts[selector.serviceId]?.staffId) === Number(member.id) && (
                          <Check size={17} className="shrink-0 text-blue-600" />
                        )}
                      </button>
                    ))
                  )}
                </>
              )}
            </div>

            <div className="border-t border-slate-200 px-4 py-2 text-right">
              <button
                type="button"
                onClick={closeSelector}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
