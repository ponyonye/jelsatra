import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Move, ZoomIn, RotateCcw, Volume2, Sparkles, Info, Camera } from 'lucide-react';
import { Animal } from '@/types/animal';
import ModelViewer from './ModelViewer';
import CameraPermissionModal, { CameraErrorSituation } from '@/components/common/CameraPermissionModal';
import { isMobileDevice } from '@/utils/device';
import {
  checkCameraOrArPermissionDenied,
  checkCameraPermissionDenied,
  checkWebXRARSupport,
  isWebXRCandidate,
  isWebXrPermissionDenied,
  setWebXrPermissionDenied
} from '@/utils/arPermissions';

interface CameraARViewerProps {
  animal: Animal;
  onClose: () => void;
  initialPermissionSituation?: CameraErrorSituation;
  autoStartCamera?: boolean;
}

/**
 * Unified SATWA (AR) Viewer (Figma Mockup 8).
 * Used as the primary AR UI on both Laptop/Desktop (with live webcam overlay behind the 3D model)
 * and Mobile smartphones (with native WebXR / Scene Viewer / Quick Look via "Mulai AR" and
 * clean 3D Interactive Mode fallback when camera/AR permission is denied).
 */
export const CameraARViewer: React.FC<CameraARViewerProps> = ({
  animal,
  onClose,
  initialPermissionSituation,
  autoStartCamera = true
}) => {
  const isMobile = isMobileDevice();

  const viewerRef = useRef<any>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasAttemptedAutoStartRef = useRef<boolean>(false);
  const launchedByUserRef = useRef<boolean>(false);
  const retryTimerRef = useRef<number | null>(null);
  const arFallbackTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef<boolean>(false);
  const isPermissionModalDismissedRef = useRef<boolean>(false);

  // Camera & AR state
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [isMirrored, setIsMirrored] = useState<boolean>(true);
  const [canActivateNativeAR, setCanActivateNativeAR] = useState<boolean>(false);
  const [useWebXRMode, setUseWebXRMode] = useState<boolean>(() => isMobile && isWebXRCandidate());
  const [allowSceneViewerFallback, setAllowSceneViewerFallback] = useState<boolean>(false);

  // Audio & banner notice state
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [noticeMessage, setNoticeMessage] = useState<string>(
    initialPermissionSituation === 'permission-denied'
      ? 'Izin kamera belum diaktifkan. Menampilkan Mode 3D Interaktif.'
      : ''
  );

  // Permission & guidance modal state
  const [permissionStatus, setPermissionStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied' | 'error'>(
    initialPermissionSituation ? 'denied' : 'idle'
  );
  const [isPermissionModalOpen, setIsPermissionModalOpen] = useState<boolean>(
    Boolean(initialPermissionSituation)
  );
  const [permissionSituation, setPermissionSituation] = useState<CameraErrorSituation>(
    initialPermissionSituation || 'permission-denied'
  );
  const [modalCustomMessage, setModalCustomMessage] = useState<string>('');
  const [isRetryingPermission, setIsRetryingPermission] = useState<boolean>(false);
  const [retryFailed, setRetryFailed] = useState<boolean>(false);

  const effectiveArModes =
    useWebXRMode && !allowSceneViewerFallback ? 'webxr' : 'scene-viewer quick-look';

  /**
   * Stops active webcam tracks to immediately release hardware camera / turn off LED.
   */
  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (err) {
          console.warn('Track stop error:', err);
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  }, []);

  const showArDeniedModal = useCallback((respectDismissed: boolean = false) => {
    if (isMobile) {
      setWebXrPermissionDenied(true);
    }
    setPermissionStatus('denied');
    setPermissionSituation('permission-denied');
    setModalCustomMessage(
      'Kami membutuhkan akses kamera agar kamu dapat melihat objek 3D secara langsung melalui Augmented Reality.'
    );
    setNoticeMessage('Izin kamera ditolak. Anda dapat menggunakan Mode 3D Interaktif.');
    if (!respectDismissed || !isPermissionModalDismissedRef.current) {
      isPermissionModalDismissedRef.current = false;
      setIsPermissionModalOpen(true);
    }
  }, [isMobile]);

  /**
   * Requests camera access:
   * - On desktop/laptop: attaches live MediaStream to background <video> for webcam AR.
   * - On mobile: probes permission via getUserMedia and stops probe tracks immediately
   *   so native WebXR / Scene Viewer retains exclusive access to the camera hardware.
   */
  const requestCameraAccess = useCallback(
    async (isExplicitUserAction: boolean = false): Promise<boolean> => {
      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setPermissionStatus('error');
        setPermissionSituation('insecure-context');
        setModalCustomMessage('Akses kamera browser memerlukan koneksi aman (HTTPS).');
        setNoticeMessage('Koneksi HTTPS diperlukan untuk akses kamera.');
        if (isExplicitUserAction || !isPermissionModalDismissedRef.current) {
          setIsPermissionModalOpen(true);
        }
        return false;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setPermissionStatus('error');
        setPermissionSituation('unsupported-browser');
        setModalCustomMessage('Peramban tidak mendukung akses kamera.');
        setNoticeMessage('Peramban tidak mendukung akses kamera. Menampilkan Mode 3D Interaktif.');
        if (isExplicitUserAction || !isPermissionModalDismissedRef.current) {
          setIsPermissionModalOpen(true);
        }
        return false;
      }

      try {
        setPermissionStatus('requesting');

        // Skip Permissions API pre-check on explicit user actions (e.g. "Coba Lagi") so
        // getUserMedia() is called directly within the user gesture to re-trigger the browser prompt
        // whenever browser policy permits it.
        if (!isExplicitUserAction) {
          const deniedByApi = isMobile
            ? (await checkCameraOrArPermissionDenied()) || isWebXrPermissionDenied()
            : await checkCameraPermissionDenied();

          if (!isMountedRef.current) return false;

          if (deniedByApi) {
            stopWebcam();
            setPermissionStatus('denied');
            setPermissionSituation('permission-denied');
            setModalCustomMessage(
              'Kami membutuhkan akses kamera agar kamu dapat melihat objek 3D secara langsung melalui Augmented Reality.'
            );
            setNoticeMessage('Izin kamera ditolak. Anda dapat menggunakan Mode 3D Interaktif.');
            if (!isPermissionModalDismissedRef.current) {
              setIsPermissionModalOpen(true);
            }
            return false;
          }
        }

        if (!isMobile) {
          stopWebcam();
        }

        const constraints: MediaStreamConstraints = isMobile
          ? { video: { facingMode: { ideal: 'environment' } }, audio: false }
          : {
              video: {
                facingMode: { ideal: 'user' },
                width: { ideal: 1920 },
                height: { ideal: 1080 }
              },
              audio: false
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (constraintErr: any) {
          if (
            constraintErr?.name === 'OverconstrainedError' ||
            constraintErr?.name === 'ConstraintNotSatisfiedError'
          ) {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw constraintErr;
          }
        }

        if (!isMountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }

        if (isMobile) {
          // Immediately release hardware camera so WebXR / Scene Viewer / Quick Look can use it
          stream.getTracks().forEach((track) => track.stop());
        } else {
          streamRef.current = stream;
          const activeTrack = stream.getVideoTracks()[0];
          const settings = activeTrack?.getSettings?.();
          setIsMirrored(settings?.facingMode !== 'environment');

          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            try {
              await videoRef.current.play();
            } catch (playErr) {
              console.warn('Video play error:', playErr);
            }
          }

          if (!isMountedRef.current) {
            stream.getTracks().forEach((track) => track.stop());
            return false;
          }
          setIsCameraActive(true);
        }

        setPermissionStatus('granted');
        setIsPermissionModalOpen(false);
        isPermissionModalDismissedRef.current = false;
        setRetryFailed(false);
        setNoticeMessage('');
        return true;
      } catch (err: any) {
        if (!isMountedRef.current) return false;
        console.warn('Camera access error:', err);
        stopWebcam();

        if (
          err.name === 'NotAllowedError' ||
          err.name === 'PermissionDeniedError' ||
          err.name === 'SecurityError'
        ) {
          setPermissionStatus('denied');
          setPermissionSituation('permission-denied');
          setModalCustomMessage(
            'Kami membutuhkan akses kamera agar kamu dapat melihat objek 3D secara langsung melalui Augmented Reality.'
          );
          setNoticeMessage('Izin kamera ditolak. Anda dapat menggunakan Mode 3D Interaktif.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setPermissionStatus('error');
          setPermissionSituation('camera-unavailable');
          setModalCustomMessage('Kamera tidak ditemukan pada perangkat ini.');
          setNoticeMessage('Kamera tidak tersedia. Menampilkan Mode 3D Interaktif.');
        } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
          setPermissionStatus('error');
          setPermissionSituation('camera-in-use');
          setModalCustomMessage('Kamera sedang digunakan oleh aplikasi lain.');
          setNoticeMessage('Kamera sedang digunakan aplikasi lain.');
        } else {
          setPermissionStatus('error');
          setPermissionSituation('general-error');
          setModalCustomMessage(err.message || 'Gagal mengakses kamera.');
          setNoticeMessage('Mode AR tidak tersedia. Menampilkan Mode 3D Interaktif.');
        }

        if (isExplicitUserAction || !isPermissionModalDismissedRef.current) {
          setIsPermissionModalOpen(true);
        }
        return false;
      }
    },
    [isMobile, stopWebcam]
  );

  // 1. Track mount status, WebXR capability, and release hardware camera/audio on unmount
  useEffect(() => {
    isMountedRef.current = true;
    if (isMobile) {
      checkWebXRARSupport().then((supported) => {
        if (isMountedRef.current) {
          setUseWebXRMode(supported);
        }
      });
    }

    return () => {
      isMountedRef.current = false;
      stopWebcam();
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (arFallbackTimerRef.current !== null) {
        window.clearTimeout(arFallbackTimerRef.current);
        arFallbackTimerRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [isMobile, stopWebcam]);

  // 2. Keep native AR button availability synchronized whenever ar-modes changes
  useEffect(() => {
    if (!isMobile) return;
    const timer = window.setTimeout(() => {
      if (isMountedRef.current && viewerRef.current) {
        setCanActivateNativeAR(Boolean(viewerRef.current.canActivateAR));
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isMobile, effectiveArModes]);

  // 3. Automatic permission check & webcam startup (runs at most once per mount)
  useEffect(() => {
    if (
      autoStartCamera &&
      !initialPermissionSituation &&
      !hasAttemptedAutoStartRef.current &&
      permissionStatus === 'idle'
    ) {
      hasAttemptedAutoStartRef.current = true;
      requestCameraAccess(false);
    }
  }, [autoStartCamera, initialPermissionSituation, permissionStatus, requestCameraAccess]);

  // 4. Escape key handling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isPermissionModalOpen) {
          setIsPermissionModalOpen(false);
          isPermissionModalDismissedRef.current = true;
          setRetryFailed(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPermissionModalOpen, onClose]);

  // 5. Sync WebXR / external AR return state via visibilitychange
  useEffect(() => {
    if (!isMobile) return;

    const handleVisibilityChange = async () => {
      if (document.visibilityState !== 'visible' || !launchedByUserRef.current) return;

      const arStatus = viewerRef.current?.getAttribute?.('ar-status');
      if (arStatus === 'session-started' || arStatus === 'object-placed') {
        launchedByUserRef.current = false;
        return;
      }

      const denied = await checkCameraOrArPermissionDenied();
      if (denied || arStatus === 'failed') {
        launchedByUserRef.current = false;
        showArDeniedModal(false);
      } else {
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
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isMobile, showArDeniedModal]);

  /**
   * Mobile "Mulai AR" trigger: launches WebXR / Scene Viewer / Quick Look,
   * or surfaces permission guidance modal if permission was denied.
   */
  const handleLaunchNativeAR = useCallback(() => {
    if (permissionStatus === 'denied' || isWebXrPermissionDenied()) {
      showArDeniedModal(false);
      return;
    }

    const viewer = viewerRef.current;
    if (viewer && viewer.canActivateAR && typeof viewer.activateAR === 'function') {
      try {
        launchedByUserRef.current = true;
        const arPromise = viewer.activateAR();
        if (arPromise && typeof arPromise.then === 'function') {
          arPromise.then(
            () => {
              if (useWebXRMode && !allowSceneViewerFallback && launchedByUserRef.current) {
                const status = viewerRef.current?.getAttribute?.('ar-status');
                if (status !== 'session-started' && status !== 'object-placed') {
                  if (arFallbackTimerRef.current !== null) {
                    window.clearTimeout(arFallbackTimerRef.current);
                  }
                  arFallbackTimerRef.current = window.setTimeout(() => {
                    arFallbackTimerRef.current = null;
                    if (launchedByUserRef.current) {
                      launchedByUserRef.current = false;
                      showArDeniedModal(false);
                    }
                  }, 100);
                }
              }
            },
            (err: any) => {
              console.warn('Native AR rejected:', err);
              if (launchedByUserRef.current) {
                launchedByUserRef.current = false;
                showArDeniedModal(false);
              }
            }
          );
        }
      } catch (err) {
        console.warn('Native AR threw:', err);
        if (launchedByUserRef.current) {
          launchedByUserRef.current = false;
          showArDeniedModal(false);
        }
      }
    } else {
      launchedByUserRef.current = false;
      isPermissionModalDismissedRef.current = false;
      requestCameraAccess(true);
    }
  }, [allowSceneViewerFallback, permissionStatus, requestCameraAccess, showArDeniedModal, useWebXRMode]);

  /**
   * Explicit "Coba Lagi" action from CameraPermissionModal.
   */
  const handleRetryPermission = useCallback(async () => {
    if (isRetryingPermission) return;
    setIsRetryingPermission(true);
    isPermissionModalDismissedRef.current = false;

    const granted = await requestCameraAccess(true);
    if (!isMountedRef.current) return;

    if (!granted) {
      setIsPermissionModalOpen(true);
      setRetryFailed(true);
      setIsRetryingPermission(false);
      return;
    }

    if (!isMobile) {
      setIsPermissionModalOpen(false);
      setRetryFailed(false);
      setIsRetryingPermission(false);
      return;
    }

    const viewer = viewerRef.current;

    // If WebXR failed earlier in this session and model-viewer latched isWebXRBlocked=true,
    // verify WebXR permission if user activation is still active and enable Scene Viewer fallback.
    if (isWebXrPermissionDenied() && useWebXRMode && !viewer?.canActivateAR && isWebXRCandidate()) {
      const userActivation = (navigator as any).userActivation;
      if (!userActivation || userActivation.isActive) {
        try {
          const testSession = await (navigator as any).xr.requestSession('immersive-ar', {
            optionalFeatures: ['hit-test', 'dom-overlay', 'light-estimation']
          });
          await testSession.end();
        } catch (xrErr: any) {
          if (!isMountedRef.current) return;
          if (xrErr?.name === 'NotAllowedError' || xrErr?.name === 'PermissionDeniedError') {
            showArDeniedModal(false);
            setIsPermissionModalOpen(true);
            setRetryFailed(true);
            setIsRetryingPermission(false);
            return;
          }
        }
      }
      setWebXrPermissionDenied(false);
      setAllowSceneViewerFallback(true);
    } else {
      setWebXrPermissionDenied(false);
    }

    if (!isMountedRef.current) return;
    setIsPermissionModalOpen(false);
    setRetryFailed(false);
    setPermissionStatus('granted');

    if (viewer?.canActivateAR && typeof viewer.activateAR === 'function') {
      try {
        launchedByUserRef.current = true;
        const arPromise = viewer.activateAR();
        if (arPromise && typeof arPromise.catch === 'function') {
          arPromise.catch((err: any) => {
            console.warn('Post-retry native AR launch rejected:', err);
            if (retryTimerRef.current !== null) {
              window.clearTimeout(retryTimerRef.current);
              retryTimerRef.current = null;
            }
            if (launchedByUserRef.current) {
              launchedByUserRef.current = false;
              setNoticeMessage('CAMERA_GRANTED');
            }
          });
        }

        if (retryTimerRef.current !== null) {
          window.clearTimeout(retryTimerRef.current);
        }
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          const arStatus = viewerRef.current?.getAttribute?.('ar-status');
          if (
            launchedByUserRef.current &&
            document.visibilityState === 'visible' &&
            arStatus !== 'session-started' &&
            arStatus !== 'object-placed'
          ) {
            launchedByUserRef.current = false;
            setNoticeMessage('CAMERA_GRANTED');
          }
        }, 700);
      } catch (err) {
        console.warn('Post-retry native AR launch error:', err);
        launchedByUserRef.current = false;
        setNoticeMessage('CAMERA_GRANTED');
      }
    } else {
      setNoticeMessage('CAMERA_GRANTED');
    }

    setIsRetryingPermission(false);
  }, [isMobile, isRetryingPermission, requestCameraAccess, showArDeniedModal, useWebXRMode]);

  const handleResetCamera = () => {
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.cameraOrbit = animal.initialCameraOrbit || '0deg 75deg 105%';
      if (animal.modelOrientation) {
        viewer.orientation = animal.modelOrientation;
      }
      viewer.cameraTarget = 'auto auto auto';
      viewer.fieldOfView = 'auto';
      if (typeof viewer.jumpCameraToGoal === 'function') {
        viewer.jumpCameraToGoal();
      }
    }
  };

  // Reset audio element if selected animal changes while viewer stays mounted
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlayingAudio(false);
  }, [animal.audioUrl]);

  const handlePlaySound = () => {
    if (!animal.audioUrl) {
      setNoticeMessage(`Berkas audio suara ${animal.commonName} sedang disiapkan oleh tim Assets.`);
      return;
    }

    if (isPlayingAudio && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setIsPlayingAudio(false);
      return;
    }

    if (!audioRef.current) {
      const audio = new Audio(animal.audioUrl);
      audio.onended = () => setIsPlayingAudio(false);
      audio.onerror = () => {
        audioRef.current = null;
        setIsPlayingAudio(false);
        setNoticeMessage(`Berkas audio suara ${animal.commonName} belum dapat dimuat.`);
      };
      audioRef.current = audio;
    } else {
      audioRef.current.currentTime = 0;
    }

    audioRef.current
      .play()
      .then(() => {
        if (isMountedRef.current) {
          setIsPlayingAudio(true);
        }
      })
      .catch((err) => {
        console.warn('Audio playback error:', err);
        setIsPlayingAudio(false);
        if (err?.name !== 'AbortError') {
          setNoticeMessage(`Tidak dapat memutar suara ${animal.commonName} di perangkat ini.`);
        }
      });
  };

  const modelSource = animal.modelGlb || '/models/poc-sample.glb';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900 text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Laptop/Desktop Live Webcam Background */}
      {!isMobile && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover z-0 transition-opacity duration-500 ${
            isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          style={{
            transform: isMirrored ? 'scaleX(-1)' : 'none'
          }}
        />
      )}

      {/* Top Header matching Figma Mockup 8 */}
      <header className="relative z-20 flex items-center justify-between px-4 py-3 safe-top bg-slate-950/80 backdrop-blur border-b border-slate-800">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 shadow-md active:scale-95 transition cursor-pointer"
          aria-label="Tutup Tampilan AR"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Kembali</span>
        </button>

        <h2 className="text-xs font-bold tracking-wider uppercase text-slate-200">
          SATWA (AR)
        </h2>

        {isMobile && canActivateNativeAR ? (
          <button
            onClick={handleLaunchNativeAR}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shadow-md active:scale-95 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Mulai AR</span>
          </button>
        ) : (
          <div className="w-16" />
        )}
      </header>

      {/* Dismissible Notice Banner (shown for permission status or audio notices) */}
      {(noticeMessage || permissionStatus === 'denied') && (
        <div className="relative z-20 mx-4 mt-2 max-w-md sm:mx-auto w-auto sm:w-full">
          <div
            className={`p-2.5 rounded-2xl border text-xs flex items-center justify-between gap-2.5 shadow-lg ${
              permissionStatus === 'granted'
                ? 'bg-emerald-950/85 border-emerald-500/40 text-emerald-200'
                : 'bg-amber-950/80 border-amber-500/40 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <Info
                className={`w-4 h-4 shrink-0 ${
                  permissionStatus === 'granted' ? 'text-emerald-400' : 'text-amber-400'
                }`}
              />
              <p className="leading-snug text-[11px]">
                {noticeMessage === 'CAMERA_GRANTED'
                  ? canActivateNativeAR
                    ? "Izin kamera aktif — ketuk 'Mulai AR' di pojok kanan atas untuk masuk ke mode AR."
                    : 'Izin kamera aktif — Anda dapat menggunakan Mode 3D Interaktif.'
                  : noticeMessage || 'Izin kamera belum diaktifkan. Menampilkan Mode 3D Interaktif.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(permissionStatus === 'denied' || permissionStatus === 'error') && (
                <button
                  onClick={() => {
                    isPermissionModalDismissedRef.current = false;
                    setIsPermissionModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[10px] font-bold border border-amber-400/40 cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                  <span>Izin</span>
                </button>
              )}
              {permissionStatus !== 'denied' && permissionStatus !== 'error' && (
                <button
                  onClick={() => setNoticeMessage('')}
                  className="text-current opacity-80 hover:opacity-100 text-xs px-1.5 py-0.5 rounded cursor-pointer"
                  aria-label="Tutup pemberitahuan"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gesture Hints Pill matching Figma Mockup 8 */}
      <div className="relative z-20 mx-auto px-4 w-full max-w-sm mt-3">
        <div className="flex items-center justify-center gap-4 py-2 px-4 rounded-full bg-slate-950/85 backdrop-blur border border-slate-800 text-xs text-slate-300 shadow-lg">
          <div className="flex items-center gap-1.5">
            <Move className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[11px]">
              {isMobile ? 'Geser satu jari untuk memutar' : 'Geser mouse untuk memutar'}
            </span>
          </div>
          <span className="text-slate-600">•</span>
          <div className="flex items-center gap-1.5">
            <ZoomIn className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[11px]">
              {isMobile ? 'Cubit untuk memperbesar' : 'Scroll untuk memperbesar'}
            </span>
          </div>
        </div>
      </div>

      {/* Decorative dashed circle reticle in background matching Mockup 8 */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-30 z-10">
        <div className="w-72 h-72 rounded-full border-2 border-dashed border-slate-600/60 flex items-center justify-center">
          <div className="w-48 h-48 rounded-full border border-slate-700/40" />
        </div>
      </div>

      {/* Central 3D Model Viewer Web Component */}
      <main className="relative flex-1 w-full h-full flex items-center justify-center z-10">
        <ModelViewer
          modelRef={viewerRef}
          src={modelSource}
          iosSrc={animal.modelUsdz}
          alt={`Model 3D ${animal.commonName}`}
          poster={animal.heroImage}
          autoRotate={false}
          cameraControls={true}
          ar={isMobile}
          arModes={effectiveArModes}
          arPlacement="floor"
          arScale="auto"
          showArButton={false}
          orientation={animal.modelOrientation}
          cameraOrbit={animal.initialCameraOrbit}
          onLoad={() => {
            if (isMobile && viewerRef.current?.canActivateAR) {
              setCanActivateNativeAR(true);
            }
          }}
          onArStatusChange={(status) => {
            if (status === 'session-started' || status === 'object-placed') {
              launchedByUserRef.current = false;
              setWebXrPermissionDenied(false);
              if (retryTimerRef.current !== null) {
                window.clearTimeout(retryTimerRef.current);
                retryTimerRef.current = null;
              }
              setNoticeMessage('');
              setPermissionStatus('granted');
            } else if (status === 'failed') {
              setCanActivateNativeAR(false);
              if (launchedByUserRef.current) {
                launchedByUserRef.current = false;
                if (retryTimerRef.current !== null) {
                  window.clearTimeout(retryTimerRef.current);
                  retryTimerRef.current = null;
                }
                showArDeniedModal(false);
              }
            }
          }}
          className="w-full h-full"
        />
      </main>

      {/* Bottom Controls & White Animal Card matching Figma Mockup 8 */}
      <footer className="relative z-20 px-4 pb-4 safe-bottom flex flex-col gap-3 max-w-md mx-auto w-full">
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={handleResetCamera}
            className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-100 text-xs font-semibold shadow-md active:scale-95 transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-slate-300" />
            <span>Reset Posisi</span>
          </button>

          <button
            onClick={handlePlaySound}
            className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold shadow-md active:scale-95 transition cursor-pointer ${
              isPlayingAudio
                ? 'bg-amber-600 text-white animate-pulse'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
            }`}
            aria-label={isPlayingAudio ? 'Hentikan Suara Satwa' : 'Putar Suara Satwa'}
          >
            <Volume2 className="w-4 h-4" />
            <span>{isPlayingAudio ? 'Hentikan Suara' : 'Suara Satwa'}</span>
          </button>
        </div>

        <div className="bg-white text-slate-900 rounded-2xl p-3.5 shadow-2xl text-center border border-slate-100">
          <h3 className="text-base font-extrabold tracking-tight text-slate-900">
            {animal.commonName}
          </h3>
          <p className="text-xs italic text-slate-500 font-medium mt-0.5">
            {animal.scientificName}
          </p>
        </div>
      </footer>

      {/* Custom Camera Permission Guidance Modal */}
      <CameraPermissionModal
        isOpen={isPermissionModalOpen}
        situation={permissionSituation}
        customMessage={modalCustomMessage}
        onRetry={handleRetryPermission}
        onClose={() => {
          setIsPermissionModalOpen(false);
          isPermissionModalDismissedRef.current = true;
          setRetryFailed(false);
        }}
        isRetrying={isRetryingPermission}
        retryFailed={retryFailed}
      />
    </div>
  );
};

export default CameraARViewer;
