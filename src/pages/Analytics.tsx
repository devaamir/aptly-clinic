import type { FC } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import PageHeader from '../components/PageHeader'
import { getDoctors, getRevenueAnalytics } from '../services/api'
import type { AppointmentDoctor, PaymentMethod, RevenueAnalytics, RevenueGroupBy } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { formatRupees, methodLabel } from '../utils/payment'
import './Analytics.css'
import { useFeatures } from '../context/FeaturesContext'

// ---------- Dates (IST, YYYY-MM-DD) ----------
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const monthStart = (d: string, back = 0) => {
  const x = new Date(`${d.slice(0, 7)}-01T00:00:00Z`)
  x.setUTCMonth(x.getUTCMonth() - back)
  return x.toISOString().slice(0, 10)
}
const daysIn = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1
const MAX_DAYS = 366

/** "1–10 Dec", "29 Dec – 4 Jan"; adds the year when the range isn't all in the current year */
const rangeText = (a: string, b: string) => {
  const withYear = a.slice(0, 4) !== b.slice(0, 4) || a.slice(0, 4) !== todayIST().slice(0, 4)
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
  const yr = withYear ? { year: 'numeric' as const } : {}
  if (a === b) return f(a, { day: 'numeric', month: 'short', ...yr })
  if (a.slice(0, 7) === b.slice(0, 7)) return `${f(a, { day: 'numeric' })}–${f(b, { day: 'numeric', month: 'short', ...yr })}`
  if (a.slice(0, 4) === b.slice(0, 4)) return `${f(a, { day: 'numeric', month: 'short' })} – ${f(b, { day: 'numeric', month: 'short', ...yr })}`
  return `${f(a, { day: 'numeric', month: 'short', year: 'numeric' })} – ${f(b, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

type Preset = 'today' | '7d' | 'month' | 'lastMonth' | '3m' | 'year' | 'custom'
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: '3m', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Custom' },
]
const presetRange = (p: Exclude<Preset, 'custom'>): [string, string] => {
  const t = todayIST()
  switch (p) {
    case 'today': return [t, t]
    case '7d': return [addDays(t, -6), t]
    case 'month': return [monthStart(t), t]
    case 'lastMonth': return [monthStart(t, 1), addDays(monthStart(t), -1)]
    case '3m': return [monthStart(t, 2), t]
    case 'year': return [`${t.slice(0, 4)}-01-01`, t]
  }
}
/** Sensible bucket size for a range; the user can still change it */
const autoGroup = (days: number): RevenueGroupBy => (days <= 31 ? 'day' : days <= 120 ? 'week' : 'month')

// ---------- Formatting ----------
const money = (n: number | null | undefined) => (n == null ? '—' : formatRupees(n))
const compact = (n: number) =>
  Math.abs(n) >= 100000 ? `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`
    : Math.abs(n) >= 1000 ? `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : `₹${n}`
const roleLabel = (r: string | null) =>
  r === 'medical-center-manager' ? 'Manager' : r === 'staff-member' ? 'Staff' : r === 'doctor' ? 'Doctor' : ''

// Categorical, fixed order per method (validated for colour-blind separation; always shown with labels)
const METHOD_COLOR: Record<PaymentMethod, string> = { cash: '#2E6BE6', upi: '#E8833A', card: '#8E5BD9' }

// ---------- Small pieces ----------
const Delta: FC<{ value: number | null | undefined; invert?: boolean }> = ({ value, invert }) => {
  if (value == null) return <span className="an-delta an-delta--flat">New</span>
  const good = invert ? value <= 0 : value >= 0
  const arrow = value > 0 ? '↑' : value < 0 ? '↓' : '→'
  return (
    <span className={`an-delta ${value === 0 ? 'an-delta--flat' : good ? 'an-delta--up' : 'an-delta--down'}`}>
      {arrow} {Math.abs(value)}%
    </span>
  )
}

/** "↑ 12% vs ₹41,500"; "New" with no "vs ₹0" when the previous period had nothing; nothing when both are empty */
const Compare: FC<{ growth: number | null | undefined; cur: number | null; prev: number | null; fmt: (n: number) => string; invert?: boolean }> = ({ growth, cur, prev, fmt, invert }) => {
  if (!prev) return cur ? <><span className="an-delta an-delta--flat">New</span><span>nothing in the previous period</span></> : <span>Nothing in either period</span>
  return <><Delta value={growth} invert={invert} /><span>vs {fmt(prev)}</span></>
}

type SeriesRow = RevenueAnalytics['series'][number]
const SeriesTooltip = ({ active, payload }: { active?: boolean; payload?: { payload: SeriesRow }[] }) => {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div className="an-tooltip">
      <div className="an-tooltip-title">{r.label}</div>
      <div className="an-tooltip-amt">{formatRupees(r.net)}</div>
      <div className="an-tooltip-row"><span>Collected</span><span>{formatRupees(r.collected)}</span></div>
      {r.refunded > 0 && <div className="an-tooltip-row"><span>Refunded</span><span>−{formatRupees(r.refunded)}</span></div>}
      <div className="an-tooltip-row"><span>Paid visits</span><span>{r.paidCount}</span></div>
    </div>
  )
}

const Analytics: FC = () => {
  const { activeContext } = useAppContext()
  const isDoctor = activeContext?.role?.toLowerCase() === 'doctor'
  const clinicId = activeContext?.medicalCenter?.id
  const { isEnabled } = useFeatures()
  const paymentsOn = isEnabled('payments')
  const refundsOn = isEnabled('payments.refunds')
  const creditsOn = isEnabled('payments.credits')

  const [preset, setPreset] = useState<Preset>('month')
  const [[startDate, endDate], setRange] = useState<[string, string]>(() => presetRange('month'))
  const [groupBy, setGroupBy] = useState<RevenueGroupBy>(() => autoGroup(daysIn(...presetRange('month'))))
  const [doctorId, setDoctorId] = useState('')
  const [doctors, setDoctors] = useState<AppointmentDoctor[]>([])

  const [data, setData] = useState<RevenueAnalytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'forbidden' | 'failed' | string | null>(null)
  const reqId = useRef(0)

  const days = daysIn(startDate, endDate)
  const rangeError = startDate > endDate ? 'The start date is after the end date.'
    : days > MAX_DAYS ? `Pick at most ${MAX_DAYS} days.`
      : endDate > todayIST() ? "The end date can't be in the future." : null

  useEffect(() => {
    if (isDoctor || !clinicId) return
    getDoctors(clinicId).then(r => { if (r.success) setDoctors(r.data) }).catch(() => { })
  }, [clinicId, isDoctor])

  const load = () => {
    if (rangeError || !paymentsOn) return
    const id = ++reqId.current
    setLoading(true)
    setError(null)
    getRevenueAnalytics({ startDate, endDate, groupBy, doctorId: doctorId || undefined })
      .then(r => { if (id === reqId.current && r.success) setData(r.data) })
      .catch((err: { response?: { status?: number; data?: { message?: string } } }) => {
        if (id !== reqId.current) return
        const status = err?.response?.status
        setError(status === 403 ? 'forbidden' : status === 400 ? err.response?.data?.message ?? 'failed' : 'failed')
      })
      .finally(() => { if (id === reqId.current) setLoading(false) })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [startDate, endDate, groupBy, doctorId, clinicId, paymentsOn])

  const pickPreset = (p: Preset) => {
    setPreset(p)
    if (p === 'custom') return
    const r = presetRange(p)
    setRange(r)
    setGroupBy(autoGroup(daysIn(...r)))
  }
  const setCustom = (which: 0 | 1, value: string) => {
    if (!value) return
    const next: [string, string] = which === 0 ? [value, endDate] : [startDate, value]
    setRange(next)
    if (next[0] <= next[1]) setGroupBy(autoGroup(daysIn(...next)))
  }

  const t = data?.totals
  const g = data?.growth ?? {}
  const empty = !!t && t.collected === 0 && t.refunded === 0

  const methodTotal = useMemo(() => (data?.byMethod ?? []).reduce((n, m) => n + m.collected, 0), [data])
  const weekdays = useMemo(() => (data?.byWeekday ?? []).map(w => ({ ...w, avg: w.days ? Math.round(w.net / w.days) : null })), [data])
  const weekdayMax = Math.max(0, ...weekdays.map(w => w.avg ?? 0))
  const busiest = weekdays.find(w => w.avg != null && w.avg === weekdayMax && weekdayMax > 0)
  const doctorMax = Math.max(0, ...(data?.byDoctor ?? []).map(d => d.net))

  // Analytics is revenue: nothing to show when the clinic doesn't track payments
  if (!paymentsOn) {
    return (
      <div className="an-container">
        <PageHeader title="Analytics" />
        <div className="an-card an-state">
          <strong>Payments aren't enabled for this clinic</strong>
          <span>Revenue analytics is built from payments recorded at the desk.</span>
        </div>
      </div>
    )
  }

  if (error === 'forbidden') {
    return (
      <div className="an-container">
        <PageHeader title="Analytics" />
        <div className="an-card an-state">
          <strong>Revenue isn't available for your role</strong>
          <span>Only roles that handle payments at this clinic can see revenue. Ask your clinic manager if you need access.</span>
        </div>
      </div>
    )
  }

  return (
    <div className="an-container">
      <PageHeader title="Analytics" />

      {/* Filters: one row above everything */}
      <div className="an-filters">
        <div className="an-presets" role="tablist" aria-label="Date range">
          {PRESETS.map(p => (
            <button key={p.key} type="button" role="tab" aria-selected={preset === p.key}
              className={`an-chip${preset === p.key ? ' on' : ''}`} onClick={() => pickPreset(p.key)}>{p.label}</button>
          ))}
        </div>
        <div className="an-filters-right">
          {!isDoctor && doctors.length > 1 && (
            <select className="an-select" value={doctorId} onChange={e => setDoctorId(e.target.value)} aria-label="Doctor">
              <option value="">All doctors</option>
              {doctors.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          <div className="an-seg" role="radiogroup" aria-label="Group by">
            {(['day', 'week', 'month'] as RevenueGroupBy[]).map(k => (
              <button key={k} type="button" role="radio" aria-checked={groupBy === k}
                className={groupBy === k ? 'on' : ''} onClick={() => setGroupBy(k)}>
                {k === 'day' ? 'Daily' : k === 'week' ? 'Weekly' : 'Monthly'}
              </button>
            ))}
          </div>
        </div>
      </div>
      {preset === 'custom' && (
        <div className="an-custom">
          <label>From <input type="date" value={startDate} max={todayIST()} onChange={e => setCustom(0, e.target.value)} /></label>
          <label>To <input type="date" value={endDate} max={todayIST()} onChange={e => setCustom(1, e.target.value)} /></label>
          {rangeError && <span className="an-error-text">{rangeError}</span>}
        </div>
      )}
      {data && (
        <div className="an-context">
          {rangeText(data.range.startDate, data.range.endDate)}{' '}
          <span className="an-muted">· compared with {rangeText(data.previousRange.startDate, data.previousRange.endDate)}</span>
        </div>
      )}

      {error && error !== 'forbidden' ? (
        <div className="an-card an-state">
          <strong>Couldn't load revenue</strong>
          <span>{error === 'failed' ? 'Please check your connection and try again.' : error}</span>
          <button type="button" className="an-btn" onClick={load}>Try again</button>
        </div>
      ) : !data || (loading && !data) ? (
        <div className="an-kpis">{[0, 1, 2, 3].map(i => <div key={i} className="an-card an-kpi"><div className="an-skel" style={{ width: '50%' }} /><div className="an-skel an-skel-lg" /><div className="an-skel" style={{ width: '70%' }} /></div>)}</div>
      ) : (
        <div className={loading ? 'an-body an-loading' : 'an-body'}>
          {/* KPIs */}
          <div className="an-kpis">
            <div className="an-card an-kpi an-kpi--hero">
              <span className="an-kpi-label">Net revenue</span>
              <span className="an-kpi-value">{money(t!.net)}</span>
              <span className="an-kpi-sub"><Compare growth={g.net} cur={t!.net} prev={data.previous.net} fmt={formatRupees} /></span>
              <span className="an-kpi-foot">{formatRupees(t!.collected)} collected{t!.refunded > 0 && ` · ${formatRupees(t!.refunded)} refunded`}</span>
            </div>
            <div className="an-card an-kpi">
              <span className="an-kpi-label">Paid visits</span>
              <span className="an-kpi-value">{t!.paidCount}</span>
              <span className="an-kpi-sub"><Compare growth={g.paidCount} cur={t!.paidCount} prev={data.previous.paidCount} fmt={String} /></span>
            </div>
            <div className="an-card an-kpi">
              <span className="an-kpi-label">Average per visit</span>
              <span className="an-kpi-value">{money(t!.avgPerVisit)}</span>
              <span className="an-kpi-sub">{t!.avgPerVisit != null ? <Compare growth={g.avgPerVisit} cur={t!.avgPerVisit} prev={data.previous.avgPerVisit} fmt={formatRupees} /> : 'No paid visits'}</span>
            </div>
            <div className={`an-card an-kpi${t!.pendingCount > 0 ? ' an-kpi--warn' : ''}`}>
              <span className="an-kpi-label">To collect</span>
              <span className="an-kpi-value">{t!.pendingCount > 0 ? `~${formatRupees(t!.pendingEstimate)}` : '₹0'}</span>
              <span className="an-kpi-sub">{t!.pendingCount > 0 ? `${t!.pendingCount} visit${t!.pendingCount === 1 ? '' : 's'} seen but unpaid` : 'Every visit is paid'}</span>
            </div>
          </div>

          {/* Over time */}
          <div className="an-card">
            <div className="an-card-head">
              <h3 className="an-title">Revenue over time</h3>
              <span className="an-muted">Net, {groupBy === 'day' ? 'per day' : groupBy === 'week' ? 'per week (Mon–Sun)' : 'per month'}</span>
            </div>
            {empty ? (
              <div className="an-empty">No payments recorded in {data.range.label}.</div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="20%">
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EEF0F3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7E8695' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                  <YAxis tick={{ fontSize: 11, fill: '#7E8695' }} axisLine={false} tickLine={false} tickFormatter={compact} width={52} />
                  <ReferenceLine y={0} stroke="#D0D5DD" />
                  <Tooltip content={<SeriesTooltip />} cursor={{ fill: '#F2F4F7' }} />
                  <Bar dataKey="net" fill="#2E6BE6" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="an-grid-2">
            {/* Methods */}
            <div className="an-card">
              <div className="an-card-head"><h3 className="an-title">Payment methods</h3><span className="an-muted">Money collected</span></div>
              {methodTotal === 0 ? <div className="an-empty an-empty--sm">No money collected.</div> : (
                <>
                  <div className="an-split" role="img" aria-label={data.byMethod.map(m => `${methodLabel(m.method)} ${Math.round((m.collected / methodTotal) * 100)}%`).join(', ')}>
                    {data.byMethod.filter(m => m.collected > 0).map(m => (
                      <span key={m.method} style={{ flexGrow: m.collected, background: METHOD_COLOR[m.method] }} title={`${methodLabel(m.method)} ${formatRupees(m.collected)}`} />
                    ))}
                  </div>
                  <ul className="an-legend">
                    {data.byMethod.map(m => (
                      <li key={m.method}>
                        <span className="an-swatch" style={{ background: METHOD_COLOR[m.method] }} />
                        <span className="an-legend-name">{methodLabel(m.method)}</span>
                        <span className="an-legend-pct">{Math.round((m.collected / methodTotal) * 100)}%</span>
                        <span className="an-legend-amt">{formatRupees(m.collected)}</span>
                        <span className="an-muted an-legend-count">{m.count} payment{m.count === 1 ? '' : 's'}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            {/* Weekdays */}
            <div className="an-card">
              <div className="an-card-head">
                <h3 className="an-title">Busiest days</h3>
                <span className="an-muted">{busiest ? `${busiest.name} · avg ${formatRupees(busiest.avg!)}` : 'Average net per day'}</span>
              </div>
              <ul className="an-bars">
                {weekdays.map(w => (
                  <li key={w.weekday} title={w.days ? `${w.days} ${w.name} in range · ${formatRupees(w.net)} total` : `No ${w.name} in range`}>
                    <span className="an-bars-name">{w.name}</span>
                    <span className="an-bars-track">
                      <span className={`an-bars-fill${busiest?.weekday === w.weekday ? ' top' : ''}`} style={{ width: weekdayMax > 0 && w.avg ? `${Math.max(2, (Math.max(0, w.avg) / weekdayMax) * 100)}%` : 0 }} />
                    </span>
                    <span className="an-bars-val">{w.avg == null ? '—' : formatRupees(w.avg)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* By doctor */}
          {!isDoctor && (
            <div className="an-card">
              <div className="an-card-head"><h3 className="an-title">By doctor</h3></div>
              {data.byDoctor.length === 0 ? <div className="an-empty an-empty--sm">No revenue in this range.</div> : (
                <div className="an-table-wrap">
                  <table className="an-table">
                    <thead><tr><th>Doctor</th><th className="num">Net</th><th className="num">Paid visits</th><th className="num">Avg / visit</th><th className="num">To collect</th></tr></thead>
                    <tbody>
                      {data.byDoctor.map(d => (
                        <tr key={d.id}>
                          <td>
                            <div className="an-doc">{d.name ?? 'Unknown doctor'}</div>
                            <div className="an-share"><span style={{ width: doctorMax > 0 ? `${(Math.max(0, d.net) / doctorMax) * 100}%` : 0 }} /></div>
                          </td>
                          <td className="num strong">{formatRupees(d.net)}</td>
                          <td className="num">{d.paidCount}</td>
                          <td className="num">{money(d.avgPerVisit)}</td>
                          <td className={`num${d.pendingCount ? ' warn' : ' an-muted'}`}>{d.pendingCount ? `${d.pendingCount} · ~${formatRupees(d.pendingEstimate)}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* By collector */}
          <div className="an-card">
            <div className="an-card-head"><h3 className="an-title">Collected by staff</h3><span className="an-muted">For cash checks: cash taken minus cash refunded</span></div>
            {data.byCollector.length === 0 ? <div className="an-empty an-empty--sm">Nobody collected money in this range.</div> : (
              <div className="an-table-wrap">
                <table className="an-table">
                  <thead><tr><th>Collected by</th><th className="num">Total</th><th className="num">Cash</th><th className="num">UPI</th><th className="num">Card</th><th className="num">Refunded</th><th className="num">Cash in hand</th></tr></thead>
                  <tbody>
                    {data.byCollector.map((c, i) => (
                      <tr key={c.id ?? `x${i}`}>
                        <td><div className="an-doc">{c.name ?? 'Unknown'}</div>{roleLabel(c.role) && <div className="an-muted an-small">{roleLabel(c.role)}</div>}</td>
                        <td className="num strong">{formatRupees(c.collected)}</td>
                        <td className="num">{formatRupees(c.cash)}</td>
                        <td className="num">{formatRupees(c.upi)}</td>
                        <td className="num">{formatRupees(c.card)}</td>
                        <td className="num">{c.refunded ? `−${formatRupees(c.refunded)}` : '—'}</td>
                        <td className="num strong">{formatRupees(c.cashInHand)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Other money */}
          <div className="an-minis">
            {refundsOn && <div className="an-card an-mini">
              <span className="an-kpi-label">Refunds</span>
              <span className="an-mini-value">{formatRupees(t!.refunded)}</span>
              <span className="an-muted an-small">{t!.refundedCount} refund{t!.refundedCount === 1 ? '' : 's'}</span>
            </div>}
            {creditsOn && <div className="an-card an-mini">
              <span className="an-kpi-label">Carried credit used</span>
              <span className="an-mini-value">{formatRupees(t!.carriedUsed)}</span>
              <span className="an-muted an-small">Paid earlier, not counted again</span>
            </div>}
            <div className="an-card an-mini">
              <span className="an-kpi-label">Kept on cancellation</span>
              <span className="an-mini-value">{formatRupees(t!.keptAmount)}</span>
              <span className="an-muted an-small">{t!.keptCount} token{t!.keptCount === 1 ? '' : 's'}{t!.movedCount ? ` · ${t!.movedCount} moved to another day (not counted)` : ''}</span>
            </div>
            {creditsOn && <div className="an-card an-mini">
              <span className="an-kpi-label">Open credits</span>
              <span className="an-mini-value">{formatRupees(t!.openCreditTotal)}</span>
              <span className="an-muted an-small">Owed to patients for a later visit</span>
            </div>}
          </div>
        </div>
      )}
    </div>
  )
}

export default Analytics
