import {describe, expect, it} from 'vitest';
import {MachineRegistry} from '../src/machine';

const QR_A =
  'https://zcode.z.ai/remote/v4?sid=sid-alpha&hash=aGFzaA%3D%3D&t=1000&name=Office%20PC&app_version=3.14.4';
const QR_B =
  'https://zcode.chatglm.site/remote/v4?sid=sid-beta&hash=aGFzaGI%3D&t=1000&name=Home%20Mac&app_version=3.14.4';

function fakeRegistry(): {reg: MachineRegistry; now: () => number; t: {v: number}} {
  const clock = {v: 1000};
  const now = () => clock.v;
  return {reg: new MachineRegistry(null, {now}), now, t: clock};
}

describe('MachineRegistry', () => {
  it('loads and restores only supported hosts without losing saved Kimi state', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    reg.addFromUrl('http://192.168.1.5:35421/');
    const kimiUrl = 'https://code-rc.kimi.com/devices/fixture-device/';
    const kimi = reg.addFromUrl(kimiUrl);
    if (!kimi.ok) throw new Error('Kimi fixture is invalid');
    reg.setLoginState(kimi.record.id, 'logged-in');
    const acceptsCredentials = (c: {kind?: string}) => c.kind === 'kimi';
    const data = reg.toJSON();
    const filtered = MachineRegistry.fromJSON(JSON.stringify(data), {acceptsCredentials})!;
    expect(filtered.sorted()).toHaveLength(1);
    expect(filtered.get(kimi.record.id)?.loginState).toBe('logged-in');
    expect(filtered.addFromUrl(QR_A)).toEqual({ok: false, reason: 'unsupported-host'});
    expect(filtered.addFromUrl('http://192.168.1.5:35421/')).toEqual({ok: false, reason: 'not-https'});
    const restored = new MachineRegistry(null, {acceptsCredentials});
    expect(restored.importMachines(data.machines)).toEqual({added: 1, updated: 0});
    expect(restored.sorted()[0].credentials.kind).toBe('kimi');
  });

  it('adds from a QR URL and defaults the name from the device name', () => {
    const {reg} = fakeRegistry();
    const r = reg.addFromUrl(QR_A);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.updatedExisting).toBe(false);
    expect(r.record.name).toBe('Office PC');
    expect(reg.size).toBe(1);
  });

  it('dedupes on sid+origin and rotates credentials only', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    reg.rename('m1', 'My Custom Name');
    reg.toggleFavorite('m1');
    const rotated =
      'https://zcode.z.ai/remote/v4?sid=sid-alpha&hash=bmV3aGFzaA%3D%3D&t=2000&name=Office%20PC';
    const r = reg.addFromUrl(rotated);
    expect(r.ok && r.updatedExisting).toBe(true);
    expect(reg.size).toBe(1);
    const m = reg.get('m1')!;
    expect(m.name).toBe('My Custom Name');
    expect(m.favorite).toBe(true);
    expect(m.credentials.hash).toBe('bmV3aGFzaA==');
  });

  it('treats the same sid on a different origin as a separate machine', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    const other =
      'https://zcode.chatglm.site/remote/v4?sid=sid-alpha&hash=aGFzaA%3D%3D';
    const r = reg.addFromUrl(other);
    expect(r.ok && !r.updatedExisting).toBe(true);
    expect(reg.size).toBe(2);
  });

  it('propagates parse failures', () => {
    const {reg} = fakeRegistry();
    expect(reg.addFromUrl('http://insecure.example/?sid=a&hash=b')).toEqual({
      ok: false,
      reason: 'not-https',
    });
    expect(reg.addFromUrl('https://zcode.z.ai/remote/v4?hash=b')).toEqual({
      ok: false,
      reason: 'missing-sid',
    });
  });

  it('sorts favorites first, then manual order', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A); // m1
    reg.addFromUrl(QR_B); // m2
    const third =
      'https://zcode.z.ai/remote/v4?sid=sid-gamma&hash=eHg%3D&name=Gamma';
    reg.addFromUrl(third); // m3
    reg.toggleFavorite('m2');
    const names = () => reg.sorted().map(m => m.name);
    expect(names()).toEqual(['Home Mac', 'Office PC', 'Gamma']);
    reg.move('m1', 1); // swap Office PC past Gamma in the non-favorite group
    expect(names()).toEqual(['Home Mac', 'Gamma', 'Office PC']);
    reg.move('m1', 1); // already last -> no-op
    expect(names()).toEqual(['Home Mac', 'Gamma', 'Office PC']);
  });

  it('rename ignores blank names', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    expect(reg.rename('m1', '   ')).toBe(true);
    expect(reg.get('m1')!.name).toBe('Office PC');
    expect(reg.rename('nope', 'x')).toBe(false);
  });

  it('touch updates lastUsedAt', () => {
    const {reg, t} = fakeRegistry();
    reg.addFromUrl(QR_A);
    t.v = 5000;
    reg.touch('m1');
    expect(reg.get('m1')!.lastUsedAt).toBe(5000);
  });

  it('removes records', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    expect(reg.remove('m1')).toBe(true);
    expect(reg.remove('m1')).toBe(false);
    expect(reg.size).toBe(0);
  });

  it('round-trips through JSON', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    reg.addFromUrl(QR_B);
    reg.toggleFavorite('m2');
    reg.rename('m1', 'Renamed');
    const json = JSON.stringify(reg.toJSON());
    const restored = MachineRegistry.fromJSON(json)!;
    expect(restored.sorted().map(m => [m.name, m.favorite])).toEqual([
      ['Home Mac', true],
      ['Renamed', false],
    ]);
    // New adds after restore continue id/order sequences.
    const again = restored.addFromUrl(
      'https://zcode.z.ai/remote/v4?sid=sid-new&hash=eHg%3D',
    );
    expect(again.ok && again.record.id).toBe('m3');
  });

  it('rejects corrupt JSON', () => {
    expect(MachineRegistry.fromJSON('not json')).toBeNull();
    expect(MachineRegistry.fromJSON('{"version":99,"machines":[]}')).toBeNull();
    expect(MachineRegistry.fromJSON(null)).not.toBeNull(); // empty -> fresh
  });

  it('adds a Kimi Code machine with a source-labeled default name', () => {
    const {reg} = fakeRegistry();
    const r = reg.addFromUrl(
      'https://code-rc.kimi.com/devices/888b349b-d6c4-4d41-8278-4cdf8fee9cf8/?rc=1&from=kimi_code_desktop',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record.name).toBe('Kimi Code Desktop 888b349b');
    expect(r.record.credentials.kind).toBe('kimi');
    // Re-pairing the same device id refreshes instead of duplicating.
    const again = reg.addFromUrl('https://code-rc.kimi.com/devices/888b349b-d6c4-4d41-8278-4cdf8fee9cf8/');
    expect(again.ok && again.updatedExisting).toBe(true);
    expect(reg.size).toBe(1);
  });

  it('round-trips a Kimi machine through JSON with kind and query flags', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    reg.addFromUrl(
      'https://code-rc.kimi.ai/devices/abc123?rc=1&from=kimi_code_cli',
    );
    const restored = MachineRegistry.fromJSON(JSON.stringify(reg.toJSON()))!;
    const kimi = restored.sorted().find(m => m.credentials.kind === 'kimi')!;
    expect(kimi.credentials.source).toBe('kimi_code_cli');
    expect(kimi.credentials.extraQuery).toBe('rc=1&from=kimi_code_cli');
    expect(kimi.name).toBe('Kimi Code CLI abc123');
  });

  it('skips retired DSH records when loading or importing a registry', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    const data = reg.toJSON();
    const legacy = {...data.machines[0], name: 'Legacy', credentials: {
      ...data.machines[0].credentials, kind: 'dsh',
    }};
    expect(reg.importMachines([legacy])).toEqual({added: 0, updated: 0});
    expect(MachineRegistry.fromJSON(JSON.stringify({
      ...data, machines: [...data.machines, legacy],
    }))?.size).toBe(1);
  });

  it('importMachines accepts kimi records and sanitizes malformed extras', () => {
    const {reg} = fakeRegistry();
    reg.addFromUrl(QR_A);
    const result = reg.importMachines([
      {
        name: 'Kimi 备份机',
        credentials: {
          sid: 'dev-1',
          hash: '',
          origin: 'https://code-rc.kimi.com',
          mid: null,
          deviceName: null,
          appVersion: null,
          issuedAt: null,
          kind: 'kimi',
          source: 'kimi_code_desktop',
          extraQuery: 'rc=1&from=kimi_code_desktop',
        },
        favorite: false,
      },
      {
        name: '坏 kind',
        credentials: {
          sid: 'dev-2',
          hash: 'x',
          origin: 'https://zcode.z.ai',
          mid: null,
          deviceName: null,
          appVersion: null,
          issuedAt: null,
          kind: 'other-vendor',
        },
      },
      {
        name: '非字符串 source 被清洗',
        credentials: {
          sid: 'dev-3',
          hash: 'x',
          origin: 'https://code-rc.kimi.ai',
          mid: null,
          deviceName: null,
          appVersion: null,
          issuedAt: null,
          kind: 'kimi',
          source: 42,
          extraQuery: true,
        },
      },
    ]);
    expect(result).toEqual({added: 2, updated: 0});
    const kimi = reg.get('m2')!;
    expect(kimi.credentials.kind).toBe('kimi');
    expect(kimi.credentials.source).toBe('kimi_code_desktop');
    const cleaned = reg.get('m3')!;
    expect(cleaned.credentials.source).toBeNull();
    expect(cleaned.credentials.extraQuery).toBeNull();
    // 坏 kind 的记录被跳过，未占用 id。
    expect(reg.size).toBe(3);
  });

  it('rejects kimi path-traversal sid, strips bad field types, and repairs corrupted counters', () => {
    const {reg} = fakeRegistry();
    const res = reg.importMachines([
      {
        name: 'Traversal',
        credentials: {
          sid: '..',
          hash: '',
          origin: 'https://code-rc.kimi.com',
          kind: 'kimi',
        },
      },
      {
        name: 'Bad appVersion',
        credentials: {
          sid: 'sid-clean',
          hash: '',
          origin: 'https://zcode.z.ai',
          appVersion: 12345,
          mid: {nested: true},
          deviceName: ['x'],
          issuedAt: 'nope',
        },
      },
    ]);
    expect(res).toEqual({added: 1, updated: 0});
    const m = reg.get('m1')!;
    expect(m.credentials.appVersion).toBeNull();
    expect(m.credentials.mid).toBeNull();
    expect(m.credentials.deviceName).toBeNull();
    expect(m.credentials.issuedAt).toBeNull();

    // Corrupt nextId / nextSortOrder in persisted JSON should be recomputed safely.
    const corrupt = JSON.stringify({
      version: 1,
      machines: [{...m, id: 'm5', sortOrder: 10}],
      nextId: 1,
      nextSortOrder: 0,
    });
    const restored = MachineRegistry.fromJSON(corrupt)!;
    const added = restored.addFromUrl('https://zcode.z.ai/remote/v4?sid=sid-next&hash=a');
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.record.id).toBe('m6');
    expect(added.record.sortOrder).toBe(11);

    // Mutating returned credentials must not corrupt internal registry state.
    const fetched = restored.get('m6')!;
    fetched.credentials.sid = 'mutated';
    expect(restored.get('m6')!.credentials.sid).toBe('sid-next');
    const sortedCopy = restored.sorted();
    sortedCopy[0].credentials.origin = 'https://evil.example';
    expect(restored.toJSON().machines[0].credentials.origin).not.toBe('https://evil.example');

    // Overflowing machine id / fractional sortOrder must not corrupt counters to Infinity/NaN.
    const overflow = JSON.stringify({
      version: 1,
      machines: [{...m, id: `m${'9'.repeat(309)}`, sortOrder: 1.5}],
      nextId: Number.MAX_SAFE_INTEGER,
      nextSortOrder: 1e308,
    });
    const safeRestored = MachineRegistry.fromJSON(overflow)!;
    const nextAdded = safeRestored.addFromUrl('https://zcode.z.ai/remote/v4?sid=sid-safe&hash=b');
    expect(nextAdded.ok).toBe(true);
    if (!nextAdded.ok) return;
    expect(nextAdded.record.id).toBe('m1');
    expect(Number.isSafeInteger(nextAdded.record.sortOrder)).toBe(true);
  });
});
