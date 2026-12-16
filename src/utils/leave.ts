import type { LeaveStatus } from '../services/types'

/** Badge colours for a leave status (Leave Management page and doctor profile) */
export const leaveStatusProps: Record<LeaveStatus, { bgColor: string; textColor: string; dotColor: string }> = {
  Approved:  { bgColor: '#ECFDF3', textColor: '#027A48', dotColor: '#12B76A' },
  Rejected:  { bgColor: '#FEF3F2', textColor: '#B42318', dotColor: '#F04438' },
  Pending:   { bgColor: '#FFFAEB', textColor: '#B54708', dotColor: '#F79009' },
  Cancelled: { bgColor: '#F2F4F7', textColor: '#344054', dotColor: '#667085' },
}

/** "2026-12-10" → "Dec 10, 2026" (read as a calendar date, no timezone shift) */
export const formatLeaveDate = (ymd: string): string => {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) return ymd
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
