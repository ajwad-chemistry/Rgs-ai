import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBrowserAuthOrigin } from './bridge/nativeBridge';

function withWindow(value: unknown, run: () => void): void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
  try {
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete (globalThis as { window?: unknown }).window;
  }
}

test('native auth prefers the hosted app origin over a separate API backend', () => {
  withWindow({
    NAYRA_API_BASE: 'https://api.example.test/v2/',
    location: { hostname: 'app.example.test', origin: 'https://app.example.test' },
  }, () => {
    assert.equal(resolveBrowserAuthOrigin(), 'https://app.example.test');
  });
});

test('bundled Android assets use only the HTTPS API host as a fallback browser origin', () => {
  withWindow({
    NAYRA_API_BASE: 'https://api.example.test/v2/',
    location: { hostname: 'appassets.androidplatform.net', origin: 'https://appassets.androidplatform.net' },
  }, () => {
    assert.equal(resolveBrowserAuthOrigin(), 'https://api.example.test');
  });
});

test('explicit hosted App URL has priority for the native OAuth hand-off', () => {
  withWindow({
    NAYRA_APP_URL: 'https://login.example.test/aura/index.html',
    NAYRA_API_BASE: 'https://api.example.test/',
    location: { hostname: 'appassets.androidplatform.net', origin: 'https://appassets.androidplatform.net' },
  }, () => {
    assert.equal(resolveBrowserAuthOrigin(), 'https://login.example.test/aura/index.html');
  });
});
