import { z } from 'zod';

/*
 * yuki-web's release endpoints: `GET /admin/releases` (root's release list, or an empty answer
 * while root has not written one), `POST /admin/releases/refresh` and `POST /admin/update`.
 */

/** Query keys of the update page. */
export const releaseKeys = {
  list: ['admin', 'releases'] as const,
  health: ['healthz'] as const,
};

export const releaseSchema = z.object({
  tag: z.string(),
  version: z.string(),
  publishedAt: z.string(),
  notes: z.string(),
  web: z.string().nullable(),
  installable: z.boolean(),
});
export type Release = z.infer<typeof releaseSchema>;

/** Root's list; `fetchedAt` and `installed` are null while root has not written one. */
export const releasesSchema = z.object({
  fetchedAt: z.string().nullable(),
  installed: z.object({ core: z.string(), web: z.string().nullable() }).nullable(),
  releases: z.array(releaseSchema),
  error: z.string().optional(),
});
export type Releases = z.infer<typeof releasesSchema>;

/** `GET /healthz`: the running yuki-web's version. */
export const healthSchema = z.object({ version: z.string() });

/** `[major, minor, patch]` of `1.2.3` or `v1.2.3`, or null. */
function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Negative, zero or positive as `a` is older, equal or newer than `b`; null if unreadable. */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null || pb === null) return null;
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The releases newer than the installed core, newest first (root lists them newest first).
 * With an unreadable installed version every release is listed; root decides.
 */
export function newerReleases(list: Releases): Release[] {
  const installed = list.installed?.core;
  if (installed === undefined) return list.releases;
  return list.releases.filter((r) => (compareVersions(r.version, installed) ?? 1) > 0);
}

/** The release the main update button offers: the newest installable newer one. */
export function recommendedRelease(list: Releases): Release | null {
  return newerReleases(list).find((r) => r.installable) ?? null;
}
