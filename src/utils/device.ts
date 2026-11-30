/**
 * Detects whether the current user agent is a mobile/tablet smartphone device.
 * Used to ensure mobile production AR fallback is strictly separated from desktop webcam testing tools.
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isMobileUA || isIPadOS;
}
