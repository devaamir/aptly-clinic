/**
 * Release notes shown to clinics in the "What's new" dialog after an update.
 *
 * Add a new entry at the TOP for every production release, and set the same
 * version in package.json (the build fails if they differ).
 *
 *  - version: semver "MAJOR.MINOR.PATCH"
 *      MAJOR (2.0.0) – big changes to how clinics work (redesign, new workflow)
 *      MINOR (1.5.0) – new features, nothing existing breaks
 *      PATCH (1.4.3) – bug fixes only. Patch releases update silently: their
 *                      notes are shown together with the next minor/major release.
 *  - force:   true only when tabs still running older code must reload right
 *             away (e.g. an API change that breaks the old screens). Open
 *             tabs will reload even if a form is open, so use it sparingly.
 *
 * vite.config.js reads this file at build time to write /version.json, which
 * already-open tabs poll to find out that a new release is live.
 */

export interface Release {
  version: string
  date: string
  title?: string
  notes: string[]
  force?: boolean
}

export const releases: Release[] = [
  {
    version: '1.0.0',
    date: '2026-12-10',
    title: 'Automatic updates',
    notes: [
      'Aptly now updates itself when a new version is released — no more hard refresh needed.',
      'After each update you will see what changed in this "What\'s new" window.',
    ],
  },
]

export const APP_VERSION = releases[0].version

/** Numeric compare of "1.4.2" style versions (1.10.0 > 1.9.0). */
export const compareVersions = (a: string, b: string): number => {
  const pa = a.split(/\D+/).map(Number)
  const pb = b.split(/\D+/).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d
  }
  return 0
}

/** Newest release marked force: true, or null. */
export const latestForcedVersion = (list: Release[] = releases): string | null =>
  list.find(r => r.force)?.version ?? null

/** True for bug-fix releases (x.y.Z with Z > 0) — no "What's new" popup. */
export const isPatchRelease = (version: string): boolean =>
  (Number(version.split('.')[2]) || 0) > 0
