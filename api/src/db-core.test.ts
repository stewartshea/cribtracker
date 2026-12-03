// src/db-core.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const VALID_KEY = '0123456789abcdef'.repeat(4);

const ORIGINAL_CRIBTRACKER_KEY = process.env.CRIBTRACKER_MASTER_KEY;
const ORIGINAL_LEGACY_KEY = process.env.NIDO_MASTER_KEY;

function setEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** The primary (rebranded) env var. */
function setMasterKey(value: string | undefined) {
  setEnv('CRIBTRACKER_MASTER_KEY', value);
}

/** The pre-rebrand env var, kept working for existing deployments. */
function setLegacyMasterKey(value: string | undefined) {
  setEnv('NIDO_MASTER_KEY', value);
}

async function freshModule() {
  vi.resetModules();
  return import('./db-core');
}

async function readKey(): Promise<string> {
  const { getMasterKeyHex } = await freshModule();
  return getMasterKeyHex();
}

afterEach(() => {
  setEnv('CRIBTRACKER_MASTER_KEY', ORIGINAL_CRIBTRACKER_KEY);
  setEnv('NIDO_MASTER_KEY', ORIGINAL_LEGACY_KEY);
  vi.resetModules();
});

describe('getMasterKeyHex', () => {
  beforeEach(() => {
    setMasterKey(VALID_KEY);
    // Clear the legacy var so a test that unsets the new one really has no key.
    setLegacyMasterKey(undefined);
  });

  it('returns a 64-hex key lowercased', async () => {
    setMasterKey(VALID_KEY.toUpperCase());
    await expect(readKey()).resolves.toBe(VALID_KEY);
  });

  it('trims surrounding whitespace', async () => {
    setMasterKey(`  ${VALID_KEY}\n`);
    await expect(readKey()).resolves.toBe(VALID_KEY);
  });

  it('caches the first key it sees', async () => {
    const { getMasterKeyHex } = await freshModule();
    expect(getMasterKeyHex()).toBe(VALID_KEY);
    setMasterKey('f'.repeat(64));
    expect(getMasterKeyHex()).toBe(VALID_KEY);
  });

  it('rejects an unset key', async () => {
    setMasterKey(undefined);
    await expect(readKey()).rejects.toThrow(/not set/);
  });

  it('rejects an empty or whitespace-only key', async () => {
    for (const empty of ['', '   ', '\t\n']) {
      setMasterKey(empty);
      await expect(readKey()).rejects.toThrow(/not set/);
    }
  });

  it('rejects non-hex input', async () => {
    setMasterKey('z'.repeat(64));
    await expect(readKey()).rejects.toThrow(/hex/);
  });

  it('rejects hex of the wrong length', async () => {
    for (const [label, value] of [
      ['too short', 'abcd'],
      ['16 hex chars', '0123456789abcdef'],
      ['one char short', 'a'.repeat(63)],
      ['one char long', 'a'.repeat(65)],
      ['twice the length', 'a'.repeat(128)],
    ] as const) {
      setMasterKey(value);
      await expect(readKey(), label).rejects.toThrow(/exactly 64 hex characters/);
    }
  });

  it('accepts the legacy NIDO_MASTER_KEY when the new var is unset', async () => {
    setMasterKey(undefined);
    setLegacyMasterKey(VALID_KEY);
    await expect(readKey()).resolves.toBe(VALID_KEY);
  });

  it('prefers CRIBTRACKER_MASTER_KEY over the legacy NIDO_MASTER_KEY', async () => {
    setMasterKey('f'.repeat(64));
    setLegacyMasterKey(VALID_KEY);
    await expect(readKey()).resolves.toBe('f'.repeat(64));
  });
});

describe('deriveKey', () => {
  it('produces a distinct 64-hex subkey per namespace', async () => {
    vi.resetModules();
    const { deriveKey } = await import('./db-core');
    const registry = deriveKey(VALID_KEY, 'nido:registry', 'nido:registry');
    const family = deriveKey(VALID_KEY, 'family-abc', 'nido:db');
    expect(registry).toMatch(/^[0-9a-f]{64}$/);
    expect(family).toMatch(/^[0-9a-f]{64}$/);
    expect(registry).not.toBe(family);
  });
});
