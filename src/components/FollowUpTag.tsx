import type { FC } from 'react'
import type { FollowUpInfo } from '../services/types'
import './FollowUpModal.css'

const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const tkn = (n: number) => String(n).padStart(2, '0')

const LoopIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" />
  </svg>
)

/**
 * "Follow-up" on a follow-up token (hover: which visit and the note), and
 * "Follow-up · 11 Dec" on a token that has one booked (the latest one that isn't cancelled).
 */
const FollowUpTag: FC<{ info: FollowUpInfo; showBooked?: boolean }> = ({ info, showBooked = true }) => {
  const of = info.followUpOf
  const booked = showBooked ? info.followUps?.find(f => f.tokenStatus !== 'cancelled') : undefined
  if (!of && !booked) return null
  return (
    <>
      {of && (
        <span className="fu-tag" title={[
          `Follow-up of Token ${tkn(of.tokenNumber)}, ${short(of.appointmentDate)} · ${of.doctor.name}`,
          info.followUpNote ? `Note: ${info.followUpNote}` : '',
        ].filter(Boolean).join('\n')}>
          <LoopIcon />Follow-up
        </span>
      )}
      {booked && (
        <span className="fu-tag fu-tag--booked" title={`Follow-up booked: Token ${tkn(booked.tokenNumber)}, ${short(booked.appointmentDate)} · ${booked.doctor.name}`}>
          Next: {short(booked.appointmentDate)} · T{tkn(booked.tokenNumber)}
        </span>
      )}
    </>
  )
}

export default FollowUpTag
