import assert from 'node:assert/strict';
import test from 'node:test';
import { formatGoogleAuthErrorMessage, getGoogleAuthErrorCode } from './googleAuthErrors';

test('unauthorized-domain guidance names the active host and Firebase setting', () => {
  const error = Object.assign(new Error('Firebase sign-in failed'), {
    code: 'auth/unauthorized-domain',
  });

  const message = formatGoogleAuthErrorMessage(error, 'login.example.test');
  assert.match(message, /login\.example\.test/);
  assert.match(message, /Authentication → Settings → Authorized domains/);
  assert.match(message, /Reference: auth\/unauthorized-domain/);
});

test('Google provider disabled error points to the provider setting', () => {
  const message = formatGoogleAuthErrorMessage({ code: 'auth/operation-not-allowed' });
  assert.match(message, /Enable Google/);
  assert.match(message, /auth\/operation-not-allowed/);
});

test('embedded user-agent error gets an actionable browser explanation', () => {
  const message = formatGoogleAuthErrorMessage(new Error('disallowed_useragent'));
  assert.match(message, /embedded browser/);
  assert.match(message, /disallowed_useragent/);
});

test('unknown Firebase errors retain their reference code without exposing raw details', () => {
  const error = Object.assign(new Error('sensitive provider response'), {
    code: 'auth/unexpected-test-error',
  });

  assert.equal(getGoogleAuthErrorCode(error), 'auth/unexpected-test-error');
  const message = formatGoogleAuthErrorMessage(error);
  assert.match(message, /auth\/unexpected-test-error/);
  assert.doesNotMatch(message, /sensitive provider response/);
});
