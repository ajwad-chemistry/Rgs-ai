// Runtime configuration shim.
// On the web this is a no-op unless a host sets window.NAYRA_API_BASE before
// this file loads. The Android WebView intercepts this exact URL and serves a
// generated version containing the operator's HTTPS backend base.
(function () {
  var base = window.NAYRA_API_BASE || '';
  if (base && base.charAt(base.length - 1) !== '/') base += '/';
  window.NAYRA_API_BASE = base;
  window.NAYRA_WS_BASE = window.NAYRA_WS_BASE || base;
  window.NAYRA_BACKEND_READY = true;
  // AURA AI branding is additive: every window.NAYRA_* global above is preserved.
  window.AURA_BRAND = {
    name: 'AURA AI',
    previousName: 'NAYRA AI',
    tagline: 'Now Aura in Your Pocket.',
    assistant: 'Zoya',
    creatorOwner: 'Abdurrehman Sir'
  };
  // Phase 8: shared Zoya voice contract (additive, no NAYRA_* global removed).
  window.AURA_VOICE = {
    wakeWord: 'Hey Zoya',
    wakeWordRequiresConsent: true,
    manualMicAlwaysAvailable: true,
    bargeIn: true,
    languages: ['ur-PK', 'hi-IN', 'en-PK', 'en-US'],
    defaultLocale: 'en-PK',
    hybrid: 'on-device Vosk wake/STT + online provider when available',
    deviceTested: false
  };
  window.NAYRA_NATIVE_HOOKS = window.NAYRA_NATIVE_HOOKS || {};
  window.NAYRA_RESOLVE_URL = function (url) {
    var b = window.NAYRA_API_BASE;
    if (!b || typeof url !== 'string' || url.charAt(0) !== '/') return url;
    if (url.indexOf('/api/') !== 0 && url.indexOf('/ws/') !== 0 && url.indexOf('/admin/') !== 0) return url;
    if (b.charAt(b.length - 1) !== '/') b += '/';
    try { return new URL(url.slice(1), b).href; } catch (_) { return url; }
  };
})();
