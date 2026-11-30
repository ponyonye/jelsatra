/**
 * Module-level tracking for WebXR AR permission denial within the current SPA session.
 * Mirrors @google/model-viewer's module-level `isWebXRBlocked` flag so navigation
 * across pages does not silently lose denial state when Permissions API omits WebXR state.
 */
let webXrPermissionDeniedInSession = false;

export function isWebXrPermissionDenied(): boolean {
  return webXrPermissionDeniedInSession;
}

export function setWebXrPermissionDenied(denied: boolean): void {
  webXrPermissionDeniedInSession = denied;
}

/**
 * Synchronous feature detection matching @google/model-viewer's IS_WEBXR_AR_CANDIDATE.
 */
export function isWebXRCandidate(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const xr = (navigator as any).xr;
  const xrSession = (window as any).XRSession;
  return Boolean(
    xr &&
      typeof xr.isSessionSupported === 'function' &&
      xrSession?.prototype &&
      typeof xrSession.prototype.requestHitTestSource === 'function'
  );
}

/**
 * Checks whether the current browser supports WebXR immersive-ar sessions.
 */
export async function checkWebXRARSupport(): Promise<boolean> {
  if (!isWebXRCandidate()) return false;
  try {
    return await (navigator as any).xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

/**
 * Checks whether any permission in the provided list is currently in the 'denied' state.
 */
async function hasAnyDeniedPermission(permissionNames: PermissionName[]): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return false;
  }

  for (const name of permissionNames) {
    try {
      const status = await navigator.permissions.query({ name });
      if (status.state === 'denied') {
        return true;
      }
    } catch {
      // Ignore unsupported permission names on browsers such as Chrome or Safari iOS
    }
  }
  return false;
}

/**
 * Checks Permissions API for a denied camera permission (used by webcam AR mode).
 */
export function checkCameraPermissionDenied(): Promise<boolean> {
  return hasAnyDeniedPermission(['camera' as PermissionName]);
}

/**
 * Checks Permissions API for any denied camera or XR spatial tracking permissions.
 */
export function checkCameraOrArPermissionDenied(): Promise<boolean> {
  return hasAnyDeniedPermission(['camera', 'xr-spatial-tracking'] as PermissionName[]);
}
