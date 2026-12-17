import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Download, Share2, X } from 'lucide-react';
import { ThermalPhotoItem } from '../types/termosync';
import { formatBytes, formatTimestampDisplay } from '../utils/bmpProcessor';

interface PhotoModalProps {
  items: ThermalPhotoItem[];
  currentIndex: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onDownload: (item: ThermalPhotoItem) => void;
  onShare: (item: ThermalPhotoItem) => void;
}

export function PhotoModal({
  items,
  currentIndex,
  onClose,
  onNavigate,
  onDownload,
  onShare,
}: PhotoModalProps) {
  const isOpen = currentIndex >= 0 && currentIndex < items.length;
  const item = isOpen ? items[currentIndex] : null;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < items.length - 1;

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        onNavigate(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && hasNext) {
        onNavigate(currentIndex + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, currentIndex, hasPrev, hasNext, onClose, onNavigate]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#05080d]/95 backdrop-blur-sm flex flex-col p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-filename"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Header */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h2
            id="modal-filename"
            className="text-sm sm:text-base font-semibold text-slate-100 truncate font-mono"
          >
            {item.filename}
          </h2>
          <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
            {currentIndex + 1} / {items.length} · Original {item.sourceWidth}×{item.sourceHeight} → Exportación 2x {item.width}×{item.height}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar visor"
          className="min-h-[44px] min-w-[44px] rounded-xl border border-[#273344] bg-[#151d2a] text-slate-200 hover:text-white hover:border-slate-500 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Image viewport */}
      <div className="flex-1 min-h-0 max-w-5xl w-full mx-auto relative flex items-center justify-center">
        {hasPrev && (
          <button
            type="button"
            onClick={() => onNavigate(currentIndex - 1)}
            aria-label="Foto anterior"
            className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-10 min-h-[44px] min-w-[44px] rounded-full border border-white/15 bg-[#0f172a]/85 text-white hover:bg-[#1e293b] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={item.url}
          alt={item.filename}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full rounded-xl border border-[#243044] object-contain bg-black shadow-2xl"
        />

        {hasNext && (
          <button
            type="button"
            onClick={() => onNavigate(currentIndex + 1)}
            aria-label="Foto siguiente"
            className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-10 min-h-[44px] min-w-[44px] rounded-full border border-white/15 bg-[#0f172a]/85 text-white hover:bg-[#1e293b] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Footer */}
      <div className="max-w-5xl w-full mx-auto pt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#111722] border border-[#243044] px-3.5 py-2.5 text-xs text-slate-400 font-mono tabular-nums">
          <span>Archivo original: {formatTimestampDisplay(item.timestamp)}</span>
          <span>
            {item.width}×{item.height} px · {formatBytes(item.sizeBytes)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onDownload(item)}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#1b2434] hover:bg-[#232f44] border border-[#324159] text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Descargar JPG</span>
          </button>
          <button
            type="button"
            onClick={() => onShare(item)}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#25d366] hover:bg-[#20bd5a] text-[#041d11] text-sm font-bold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] whitespace-nowrap cursor-pointer"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span>WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  );
}
