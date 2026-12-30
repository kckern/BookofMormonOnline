/**
 * studyAlertPreferences / setStudyAlertPreferences (spec 2026-11-30 §5.4-5.5):
 * auth required, caller-only, merges only metadata.studyAlerts, membership checked for mutes.
 */
import { describe, expect, it } from 'vitest';
import { md5 } from '../../src/auth/identity.js';
import { studyAlertsResolvers } from '../../src/graphql/resolvers/studyAlerts.js';
import { scriptedDb } from '../helpers/scriptedDb.js';

type Fn = (root: unknown, args: Record<string, unknown>, ctx: unknown) => Promise<Record<string, unknown>>;
const query = studyAlertsResolvers.Query!.studyAlertPreferences as unknown as Fn;
const mutate = studyAlertsResolvers.Mutation!.setStudyAlertPreferences as unknown as Fn;
const ME = md5('kc');

function world(metadata: unknown, opts: { member?: string | null; noRow?: boolean } = {}) {
  return scriptedDb((sql) => {
    if (/^select `metadata` from `messenger_users`/.test(sql)) return opts.noRow ? [] : [{ metadata }];
    if (/^select `state` from `messenger_members`/.test(sql)) return opts.member === null ? [] : [{ state: opts.member ?? 'joined' }];
    if (/inner join `messenger_channels`/.test(sql)) return [{ channel_url: 'p1', name: 'Morning readers' }, { channel_url: 'p2', name: 'Zion' }];
    return undefined;
  });
}
const authed = (db: unknown) => ({ db, auth: { userId: 'kc' } });
const storedMetadata = (s: ReturnType<typeof scriptedDb>) => {
  const upd = s.queries.find((q) => /^update `messenger_users` set `metadata`/.test(q.sql));
  return upd ? JSON.parse(String(upd.parameters[0])) : null;
};

describe('study alert preferences resolvers', () => {
  it('reject an anonymous caller (query and mutation) and write nothing', async () => {
    const s = world(null);
    await expect(query(null, {}, { db: s.db, auth: null })).rejects.toThrow(/Authentication required/);
    await expect(mutate(null, { share: true }, { db: s.db, auth: null })).rejects.toThrow(/Authentication required/);
    expect(s.queries).toHaveLength(0);
  });

  it('query returns the defaults (share off, receive on) and the eligible groups', async () => {
    const s = world('{"bookmark":"x"}');
    const r = await query(null, {}, authed(s.db));
    expect(r).toMatchObject({ share: false, receive: true, mutedGroups: [], prompted: false });
    expect(r['groups']).toEqual([
      { channelUrl: 'p1', name: 'Morning readers', muted: false },
      { channelUrl: 'p2', name: 'Zion', muted: false },
    ]);
    // Reads only the caller's own row.
    expect(s.queries[0]!.parameters).toEqual([ME]);
  });

  it('mutation merges only studyAlerts and keeps other metadata keys', async () => {
    const s = world('{"bookmark":"x","studyAlerts":{"receive":false}}');
    const r = await mutate(null, { share: true, prompted: true }, authed(s.db));
    expect(r).toMatchObject({ share: true, receive: false, prompted: true, mutedGroups: [] });
    expect(storedMetadata(s)).toEqual({ bookmark: 'x', studyAlerts: { share: true, receive: false, prompted: true, mutedGroups: [] } });
  });

  it('mutes and unmutes a group the caller has joined', async () => {
    const s = world('{}');
    const r = await mutate(null, { channelUrl: 'p1', muted: true }, authed(s.db));
    expect(r['mutedGroups']).toEqual(['p1']);
    expect((r['groups'] as Array<{ channelUrl: string; muted: boolean }>).find((g) => g.channelUrl === 'p1')!.muted).toBe(true);
    const s2 = world('{"studyAlerts":{"mutedGroups":["p1","p2"]}}');
    const r2 = await mutate(null, { channelUrl: 'p1', muted: false }, authed(s2.db));
    expect(r2['mutedGroups']).toEqual(['p2']);
  });

  it('refuses to mute a group the caller is not a joined member of', async () => {
    for (const member of [null, 'requested', 'invited', 'banned']) {
      const s = world('{}', { member });
      await expect(mutate(null, { channelUrl: 'other', muted: true }, authed(s.db))).rejects.toThrow(/Not a member/);
      expect(s.writes()).toHaveLength(0);
    }
  });

  it('fails cleanly when the caller has no messenger row yet', async () => {
    const s = world(null, { noRow: true });
    await expect(mutate(null, { share: true }, authed(s.db))).rejects.toThrow(/messenger profile/);
    expect(s.writes()).toHaveLength(0);
  });
});
