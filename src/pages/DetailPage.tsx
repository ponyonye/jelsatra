import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, MapPin, Utensils, Sparkles, Box, Loader2 } from 'lucide-react';
import animalsData from '@/data/animals.json';
import { Animal } from '@/types/animal';
import { ConservationBadge } from '@/components/common/ConservationBadge';
import ModelViewer from '@/ar/ModelViewer';
import CameraARViewer from '@/ar/CameraARViewer';
import MobileARFallbackViewer from '@/ar/MobileARFallbackViewer';
import { CameraErrorSituation } from '@/components/common/CameraPermissionModal';
import { isMobileDevice } from '@/utils/device';
import {
  checkCameraOrArPermissionDenied,
  checkWebXRARSupport,
  isWebXRCandidate,
  isWebXrPermissionDenied,
  setWebXrPermissionDenied
} from '@/utils/arPermissions';

export const DetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const viewerRef = useRef<any>(null);
  const launchedByUserRef = useRef<boolean>(false);
  const preCheckedDeniedRef = useRef<boolean>(false);
  const arFallbackTimerRef = useRef<number | null>(null);
  const isAROpenRef = useRef<boolean>(false);

  const animals: Animal[] = animalsData as Animal[];
  const animal = animals.find((a) => a.slug === slug);

  const [isModelReady, setIsModelReady] = useState<boolean>(false);
  const [loadPercent, setLoadPercent] = useState<number>(0);
  const [isAROpen, setIsAROpen] = useState<boolean>(false);
  const [initialArError, setInitialArError] = useState<CameraErrorSituation | undefined>(undefined);
  const [useWebXRMode, setUseWebXRMode] = useState<boolean>(() => isWebXRCandidate());

  isAROpenRef.current = isAROpen;

  const openDeniedFallback = () => {
    if (arFallbackTimerRef.current !== null) {
      window.clearTimeout(arFallbackTimerRef.current);
      arFallbackTimerRef.current = null;
    }
    launchedByUserRef.current = false;
    setWebXrPermissionDenied(true);
    preCheckedDeniedRef.current = true;
    setInitialArError('permission-denied');
    setIsAROpen(true);
  };

  useEffect(() => {
    let isMounted = true;
    let cameraPermissionStatus: PermissionStatus | null = null;

    const syncPermissionState = async () => {
      const denied = (await checkCameraOrArPermissionDenied()) || isWebXrPermissionDenied();
      if (isMounted) {
        preCheckedDeniedRef.current = denied;
      }
      return denied;
    };

    const handlePermissionChange = () => {
      if (!isMounted || !cameraPermissionStatus) return;
      if (cameraPermissionStatus.state === 'denied') {
        preCheckedDeniedRef.current = true;
      } else {
        preCheckedDeniedRef.current = isWebXrPermissionDenied();
      }
    };

    syncPermissionState();

    checkWebXRARSupport().then((supported) => {
      if (isMounted) {
        setUseWebXRMode(supported);
      }
    });

    if (
      typeof navigator !== 'undefined' &&
      navigator.permissions &&
      typeof navigator.permissions.query === 'function'
    ) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (!isMounted) return;
          cameraPermissionStatus = status;
          if (status.state === 'denied') {
            preCheckedDeniedRef.current = true;
          }
          status.addEventListener?.('change', handlePermissionChange);
        })
        .catch(() => {
          // Ignore browsers without camera permission query support
        });
    }

    const handleVisibilityChange = async () => {
      if (document.visibilityState !== 'visible') return;

      const denied = await syncPermissionState();
      if (!isMounted || !launchedByUserRef.current || isAROpenRef.current) return;

      const viewer = viewerRef.current;
      const arStatus = viewer?.getAttribute?.('ar-status');

      if (arStatus === 'session-started' || arStatus === 'object-placed') {
        launchedByUserRef.current = false;
        return;
      }

      if (denied || arStatus === 'failed') {
        openDeniedFallback();
      } else {
        // Allow trailing ar-status="failed" or activateAR() rejection to still trigger the modal
        if (arFallbackTimerRef.current !== null) {
          window.clearTimeout(arFallbackTimerRef.current);
        }
        arFallbackTimerRef.current = window.setTimeout(() => {
          arFallbackTimerRef.current = null;
          launchedByUserRef.current = false;
        }, 1000);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      cameraPermissionStatus?.removeEventListener?.('change', handlePermissionChange);
      if (arFallbackTimerRef.current !== null) {
        window.clearTimeout(arFallbackTimerRef.current);
        arFallbackTimerRef.current = null;
      }
    };
  }, []);

  if (!animal) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <h2 className="text-lg font-bold text-slate-800">Satwa Tidak Ditemukan</h2>
        <p className="text-xs text-slate-500 mt-1 mb-4">
          Tautan satwa yang Anda tuju mungkin belum tersedia atau salah ketik.
        </p>
        <button
          onClick={() => navigate('/')}
          className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold shadow active:scale-95 transition"
        >
          Kembali ke Galeri
        </button>
      </div>
    );
  }

  const modelSource = animal.modelGlb || '/models/poc-sample.glb';

  /**
   * Smart AR Launch:
   * - On mobile devices supporting Native AR (Android ARCore / Google Scene Viewer & iOS Quick Look),
   *   directly launches native AR mode within the user gesture.
   * - On laptops/desktops or devices without native ARCore, launches the in-browser Webcam AR mode.
   * - If native AR fails or is unavailable on Android, automatically falls back to Webcam AR mode.
   */
  const handleStartAR = () => {
    const viewer = viewerRef.current;
    const mobile = isMobileDevice();

    if (!mobile) {
      // Desktop/laptop always uses in-browser Webcam AR experience
      launchedByUserRef.current = false;
      setInitialArError(undefined);
      setIsAROpen(true);
      return;
    }

    // Synchronous cached pre-check: avoids awaiting before activateAR() so transient user activation is preserved
    if (preCheckedDeniedRef.current || isWebXrPermissionDenied()) {
      launchedByUserRef.current = false;
      setInitialArError('permission-denied');
      setIsAROpen(true);
      return;
    }

    if (viewer && viewer.canActivateAR) {
      try {
        launchedByUserRef.current = true;
        const arPromise = viewer.activateAR();
        if (arPromise && typeof arPromise.then === 'function') {
          arPromise.then(
            () => {
              // When WebXR-only mode settles without starting an AR session or firing ar-status="failed",
              // still open the permission guidance modal instead of silently doing nothing.
              if (useWebXRMode && launchedByUserRef.current) {
                const status = viewerRef.current?.getAttribute?.('ar-status');
                if (status !== 'session-started' && status !== 'object-placed') {
                  if (arFallbackTimerRef.current !== null) {
                    window.clearTimeout(arFallbackTimerRef.current);
                  }
                  arFallbackTimerRef.current = window.setTimeout(() => {
                    arFallbackTimerRef.current = null;
                    if (launchedByUserRef.current) {
                      openDeniedFallback();
                    }
                  }, 100);
                }
              }
            },
            (err: any) => {
              console.warn('Native AR activation rejected, switching to fallback AR:', err);
              if (launchedByUserRef.current) {
                openDeniedFallback();
              }
            }
          );
        }
      } catch (err: any) {
        console.warn('Native AR threw synchronously, switching to fallback AR:', err);
        if (launchedByUserRef.current) {
          openDeniedFallback();
        }
      }
    } else {
      // Non-ARCore devices or when WebXR was previously blocked
      launchedByUserRef.current = false;
      setInitialArError(undefined);
      setIsAROpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col justify-between selection:bg-emerald-500 selection:text-white">
      {/* Top Header matching Figma Mockup 2-7 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-100 safe-top px-4 py-3 shadow-xs">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs active:scale-95 transition"
            aria-label="Kembali ke Galeri"
          >
            <ChevronLeft className="w-4 h-4 text-slate-600" />
            <span>Kembali</span>
          </button>

          <h1 className="text-sm font-extrabold tracking-wider text-slate-900 uppercase">
            DETAIL SATWA
          </h1>
        </div>
      </header>

      {/* Main Detail Content */}
      <main className="flex-1 max-w-md mx-auto w-full px-4 py-4 pb-28">
        {/*
          Hero Visual Slot:
          Maintains aspect-[16/10] space in the detail page flow.
          Renders 3D Model Viewer with heroImage as seamless poster.
        */}
        <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden bg-slate-900 border border-slate-200/80 mb-4 shadow-sm">
          <ModelViewer
            modelRef={viewerRef}
            src={modelSource}
            iosSrc={animal.modelUsdz}
            alt={`Model 3D ${animal.commonName}`}
            poster={animal.heroImage}
            autoRotate={false}
            cameraControls={true}
            ar={true}
            arModes={useWebXRMode ? 'webxr' : 'scene-viewer quick-look'}
            arPlacement="floor"
            arScale="auto"
            showArButton={false}
            orientation={animal.modelOrientation}
            cameraOrbit={animal.initialCameraOrbit}
            onLoad={() => setIsModelReady(true)}
            onProgress={(p) => setLoadPercent(p)}
            onArStatusChange={(status) => {
              if (status === 'session-started' || status === 'object-placed') {
                if (arFallbackTimerRef.current !== null) {
                  window.clearTimeout(arFallbackTimerRef.current);
                  arFallbackTimerRef.current = null;
                }
                launchedByUserRef.current = false;
                setWebXrPermissionDenied(false);
              } else if (status === 'failed' && launchedByUserRef.current) {
                openDeniedFallback();
              }
            }}
            className="w-full h-full"
          />
        </div>

        {/* Status Badges matching Figma Mockup 2-7 */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="px-3.5 py-1 rounded-full text-xs font-semibold bg-[#1c6442] text-white shadow-xs">
            {animal.protectionStatus}
          </span>
          <span className="px-3.5 py-1 rounded-full text-xs font-semibold bg-[#dc2626] text-white shadow-xs">
            Prioritas konservasi nasional
          </span>
          {animal.conservationStatus && (
            <ConservationBadge status={animal.conservationStatus} showFullLabel={true} />
          )}
        </div>

        {/* Animal Names */}
        <div className="mt-2.5 text-center">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 leading-tight">
            {animal.commonName}
          </h2>
          <p className="text-sm italic text-slate-500 font-normal mt-0.5">
            {animal.scientificName}
          </p>
        </div>

        {/* Info Cards matching Figma Mockups 2-7 */}
        <div className="mt-4 space-y-3">
          {/* Card 1: Habitat & Wilayah Persebaran */}
          <section className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100/90 flex items-center justify-center text-amber-700 shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">
                Habitat dan wilayah persebaran
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {animal.habitatDistributionText ||
                  `${animal.commonName} hidup di ${animal.habitat.toLowerCase()}. Satwa ini dapat ditemukan secara alami di ${animal.distribution}.`}
              </p>
            </div>
          </section>

          {/* Card 2: Makanan */}
          <section className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100/90 flex items-center justify-center text-amber-700 shrink-0">
              <Utensils className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">
                Makanan
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {animal.diet}
              </p>
            </div>
          </section>

          {/* Card 3: Fakta Unik */}
          <section className="bg-amber-50/30 rounded-2xl p-4 border border-amber-200/60 shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-slate-900">
                Fakta unik
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {animal.funFactNarrative || animal.funFacts.join(' ')}
              </p>
            </div>
          </section>
        </div>
      </main>

      {/* Fixed Bottom Action Bar: Directly launches Fullscreen AR with Laptop Webcam */}
      <aside className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-100 p-4 safe-bottom">
        <div className="max-w-md mx-auto">
          <button
            onClick={handleStartAR}
            disabled={!isModelReady && loadPercent < 100 && !viewerRef.current?.loaded}
            className={`w-full flex items-center justify-center gap-2.5 py-3.5 px-6 rounded-2xl font-bold text-sm shadow-lg transition active:scale-[0.98] cursor-pointer ${
              !isModelReady && loadPercent < 100 && !viewerRef.current?.loaded
                ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                : 'bg-[#1c6442] hover:bg-emerald-700 text-white shadow-emerald-950/15'
            }`}
            aria-label="Lihat dalam AR (3D)"
          >
            {!isModelReady && loadPercent < 100 && !viewerRef.current?.loaded ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                <span>Menyiapkan Model 3D ({loadPercent}%)...</span>
              </>
            ) : (
              <>
                <Box className="w-5 h-5 text-emerald-200" />
                <span>Lihat dalam AR (3D)</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Separated AR Experience: Mobile Production 3D Fallback vs Desktop Webcam Testing Viewer */}
      {isAROpen &&
        (isMobileDevice() ? (
          <MobileARFallbackViewer
            animal={animal}
            onClose={() => {
              launchedByUserRef.current = false;
              setIsAROpen(false);
              setInitialArError(undefined);
              checkCameraOrArPermissionDenied().then((denied) => {
                preCheckedDeniedRef.current = denied || isWebXrPermissionDenied();
              });
            }}
            initialPermissionSituation={initialArError}
            checkCameraOnMount={!initialArError}
          />
        ) : (
          <CameraARViewer
            animal={animal}
            onClose={() => {
              launchedByUserRef.current = false;
              setIsAROpen(false);
              setInitialArError(undefined);
            }}
            showNativeARButton={true}
            autoStartCamera={true}
          />
        ))}
    </div>
  );
};

export default DetailPage;
