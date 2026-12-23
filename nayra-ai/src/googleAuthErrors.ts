export function getGoogleAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.match(/\bauth\/[a-z0-9-]+\b/i)?.[0] || '';
}

export function formatGoogleAuthErrorMessage(error: unknown, host = ''): string {
  const code = getGoogleAuthErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const reference = code ? `\nReference: ${code}` : '';

  if (/disallowed_useragent/i.test(rawMessage)) {
    return 'Google blocked sign-in inside an embedded browser. AURA now uses a secure external browser on Android; on web, open the app in Chrome or Safari.\nReference: disallowed_useragent';
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Firebase has not authorized ${host ? `“${host}”` : 'this app domain'}. Add this exact host in Firebase Console → Authentication → Settings → Authorized domains, then try again.${reference}`;
    case 'auth/operation-not-allowed':
      return `Google sign-in is disabled for this Firebase project. Enable Google under Firebase Console → Authentication → Sign-in method, then try again.${reference}`;
    case 'auth/popup-blocked':
      return `The browser blocked the Google sign-in window. Allow pop-ups or reopen AURA in a standard browser and try again.${reference}`;
    case 'auth/operation-not-supported-in-this-environment':
      return `This browser cannot complete Google sign-in here. Use the secure browser sign-in option or open AURA in Chrome or Safari.${reference}`;
    case 'auth/popup-closed-by-user':
      return `Google sign-in was closed before it finished. Reopen the sign-in window to continue.${reference}`;
    case 'auth/cancelled-popup-request':
      return `Another Google sign-in request is already open. Finish that window, then try again.${reference}`;
    case 'auth/network-request-failed':
      return `AURA could not reach Google or Firebase. Check your internet connection and try again.${reference}`;
    case 'auth/web-storage-unsupported':
      return `This browser is blocking the storage required for sign-in. Enable cookies and site storage, then try again.${reference}`;
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return `Firebase rejected this app's configuration. Verify the Firebase project/API key and its restrictions in Firebase Console.${reference}`;
    case 'auth/invalid-oauth-client-id':
      return `Google OAuth is not configured for this Firebase project. Check the Google provider and OAuth client settings in Firebase Console.${reference}`;
    case 'auth/browser-unavailable':
      return `AURA could not open a secure browser for Google sign-in. Reopen the app and try again.${reference}`;
    case 'auth/native-browser-origin-not-configured':
      return `Set an HTTPS AURA App URL in Android Settings → Section 15. It must serve the hosted AURA page so the secure Google sign-in hand-off can finish.${reference}`;
    case 'auth/missing-google-credential':
      return `Google completed the browser step but did not return a sign-in credential. Try again; if it repeats, check the Google provider settings in Firebase Console.${reference}`;
    case 'auth/missing-user':
      return `Google sign-in returned no account. Please start the sign-in again.${reference}`;
    default:
      return `Google sign-in could not be completed. Please try again.${reference}`;
  }
}
