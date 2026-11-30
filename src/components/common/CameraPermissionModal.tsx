import React, { useEffect, useRef } from 'react';
import {
  Camera,
  AlertCircle,
  X,
  RefreshCw,
  Loader2,
  Lock,
  Settings,
  HelpCircle,
  VideoOff
} from 'lucide-react';

export type CameraErrorSituation =
  | 'permission-denied'
  | 'permission-blocked'
  | 'camera-unavailable'
  | 'camera-in-use'
  | 'unsupported-browser'
  | 'insecure-context'
  | 'general-error';

export interface CameraPermissionModalProps {
  isOpen: boolean;
  situation?: CameraErrorSituation;
  customMessage?: string;
  onRetry: () => void | Promise<void>;
  onClose: () => void;
  isRetrying?: boolean;
  retryFailed?: boolean;
}

interface ModalContentConfig {
  title: string;
  description: string;
  instructions: string[];
  icon: React.ReactNode;
  iconBgClass: string;
}

export const CameraPermissionModal: React.FC<CameraPermissionModalProps> = ({
  isOpen,
  situation = 'permission-denied',
  customMessage,
  onRetry,
  onClose,
  isRetrying = false,
  retryFailed = false
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);

  // Lock background scrolling and manage keyboard accessibility
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus primary button on mount
    const timer = setTimeout(() => {
      primaryButtonRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      // Simple focus trap
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;

        const firstElement = focusable[0];
        const lastElement = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === firstElement) {
          e.preventDefault();
          lastElement.focus();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Configuration mapped to exact situation requirements
  const getContentConfig = (): ModalContentConfig => {
    switch (situation) {
      case 'camera-unavailable':
        return {
          title: 'Kamera Tidak Ditemukan',
          description:
            customMessage ||
            'Perangkat kamera tidak terdeteksi pada perangkat ini. Pastikan kamera internal atau webcam eksternal terhubung dan terpasang dengan baik.',
          instructions: [
            'Pastikan webcam atau kamera perangkat Anda tersambung dengan benar.',
            'Periksa apakah driver kamera Anda aktif di pengaturan perangkat.',
            'Tutup dan buka kembali peramban, lalu tekan tombol Coba Lagi.'
          ],
          icon: <VideoOff className="w-6 h-6 text-amber-700" />,
          iconBgClass: 'bg-amber-100'
        };

      case 'camera-in-use':
        return {
          title: 'Kamera Sedang Digunakan',
          description:
            customMessage ||
            'Kamera tidak dapat diakses karena sedang digunakan oleh aplikasi lain (seperti Zoom, Google Meet, Teams, atau aplikasi kamera bawaan).',
          instructions: [
            'Tutup aplikasi lain yang sedang menggunakan kamera pada perangkat Anda.',
            'Tutup tab peramban lain yang mungkin sedang mengakses kamera.',
            'Kembali ke halaman ini dan tekan tombol Coba Lagi.'
          ],
          icon: <AlertCircle className="w-6 h-6 text-amber-700" />,
          iconBgClass: 'bg-amber-100'
        };

      case 'unsupported-browser':
        return {
          title: 'Peramban Tidak Mendukung Kamera',
          description:
            customMessage ||
            'Peramban web yang Anda gunakan saat ini tidak mendukung fitur akses kamera web (getUserMedia).',
          instructions: [
            'Buka website ini menggunakan peramban modern yang didukung (Google Chrome di Android/PC, Safari di iOS/macOS, atau Microsoft Edge).',
            'Pastikan peramban Anda telah diperbarui ke versi rilis terbaru.'
          ],
          icon: <HelpCircle className="w-6 h-6 text-red-700" />,
          iconBgClass: 'bg-red-100'
        };

      case 'insecure-context':
        return {
          title: 'Koneksi Aman (HTTPS) Diperlukan',
          description:
            customMessage ||
            'Akses kamera browser memerlukan koneksi aman (HTTPS) demi privasi dan keamanan pengguna.',
          instructions: [
            'Pastikan alamat website diawali dengan https:// (bukan http://).',
            'Jika sedang menjalankan di lingkungan pengembangan lokal, gunakan localhost.'
          ],
          icon: <Lock className="w-6 h-6 text-red-700" />,
          iconBgClass: 'bg-red-100'
        };

      case 'permission-denied':
      case 'permission-blocked':
      case 'general-error':
      default:
        return {
          title: 'Aktifkan Akses Kamera',
          description:
            customMessage ||
            'Kami membutuhkan akses kamera agar kamu dapat melihat objek 3D secara langsung melalui Augmented Reality.',
          instructions: [
            'Buka pengaturan situs melalui ikon di sebelah alamat website.',
            'Cari pengaturan izin Kamera.',
            'Ubah izin kamera menjadi Izinkan (Allow).',
            'Kembali ke halaman ini dan tekan tombol Coba Lagi.'
          ],
          icon: <Camera className="w-6 h-6 text-amber-700" />,
          iconBgClass: 'bg-amber-100'
        };
    }
  };

  const config = getContentConfig();

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs select-none animate-in fade-in duration-200"
      onClick={onClose}
      aria-hidden={!isOpen}
    >
      {/* Modal Dialog Card */}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="camera-modal-title"
        aria-describedby="camera-modal-desc"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-100 text-slate-800 max-h-[92vh] overflow-y-auto"
      >
        {/* Top Header Section */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl ${config.iconBgClass} flex items-center justify-center shrink-0`}
            >
              {config.icon}
            </div>
            <div>
              <h2
                id="camera-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight leading-tight"
              >
                {config.title}
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md mt-0.5">
                <Settings className="w-3 h-3" />
                <span>Panduan Izin Peramban</span>
              </span>
            </div>
          </div>

          {/* Close Icon Button */}
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 active:scale-95 transition cursor-pointer shrink-0"
            aria-label="Tutup panduan izin kamera"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Description */}
        <p
          id="camera-modal-desc"
          className="text-xs sm:text-sm text-slate-600 leading-relaxed mb-4"
        >
          {config.description}
        </p>

        {/* Retry Failed Feedback Banner (Displayed if user clicked Coba Lagi but permission remains denied) */}
        {retryFailed && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-300/80 text-amber-900 text-xs flex items-start gap-2.5 shadow-xs animate-in fade-in duration-150">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-amber-950">Akses Kamera Masih Diblokir Browser</p>
              <p className="text-[11px] text-amber-800 mt-0.5 leading-snug">
                Jika Anda sebelumnya memilih <strong>&quot;Never allow&quot; / Blokir</strong>, browser melarang website memunculkan pop-up izin otomatis. Ketuk ikon <strong>ⓘ / gembok</strong> di sebelah alamat website, ubah izin Kamera menjadi <strong>&quot;Izinkan&quot; (Allow)</strong> atau <strong>Reset izin</strong>, lalu tekan <strong>Coba Lagi</strong>.
              </p>
            </div>
          </div>
        )}

        {/* Instructions Steps Card */}
        <div className="bg-slate-50/90 rounded-2xl p-3.5 sm:p-4 border border-slate-100 mb-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
            Langkah-langkah Mengaktifkan:
          </div>
          <ol className="space-y-2.5">
            {config.instructions.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                  {idx + 1}
                </span>
                <span className="text-xs sm:text-[13px] text-slate-700 font-medium leading-snug">
                  {step}
                </span>
              </li>
            ))}
          </ol>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          {/* Primary Action: Coba Lagi */}
          <button
            ref={primaryButtonRef}
            onClick={onRetry}
            disabled={isRetrying}
            className={`w-full flex items-center justify-center gap-2 py-3 px-5 rounded-2xl font-bold text-xs sm:text-sm shadow-md transition active:scale-[0.98] cursor-pointer ${
              isRetrying
                ? 'bg-emerald-800 text-emerald-100 cursor-wait'
                : 'bg-[#1c6442] hover:bg-emerald-700 text-white shadow-emerald-950/15'
            }`}
          >
            {isRetrying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-white" />
                <span>Memeriksa Izin Kamera...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4 text-emerald-200" />
                <span>Coba Lagi</span>
              </>
            )}
          </button>

          {/* Secondary Action: Mengerti / Tutup */}
          <button
            onClick={onClose}
            className="w-full py-2.5 px-5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs active:scale-[0.98] transition cursor-pointer text-center"
          >
            Mengerti / Tutup
          </button>
        </div>
      </div>
    </div>
  );
};

export default CameraPermissionModal;
