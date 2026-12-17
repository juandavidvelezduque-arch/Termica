import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Share2,
  Thermometer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_COMPANY,
  EQUIPMENT_PRESETS,
  ExportConfig,
  MAX_OBSERVATION_LENGTH,
  OBSERVATION_PRESETS,
  STORAGE_COMPANY_KEY,
  STORAGE_HISTORY_KEY,
  ThermalPhotoItem,
} from './types/termosync';
import {
  convertBmpFile,
  createSampleThermalBmpFile,
  formatBytes,
  formatTimestampDisplay,
  getFileSignature,
} from './utils/bmpProcessor';
import { WatermarkPreviewStrip } from './components/WatermarkPreviewStrip';
import { PhotoModal } from './components/PhotoModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PWAInstallButton } from './components/PWAInstallButton';

function loadSavedHistory(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function loadSavedCompany(): string {
  try {
    const saved = localStorage.getItem(STORAGE_COMPANY_KEY);
    if (saved !== null && saved.trim() !== '') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_COMPANY;
}

export default function App() {
  const [company, setCompany] = useState<string>(loadSavedCompany);
  const [equipment, setEquipment] = useState<string>('');
  const [observation, setObservation] = useState<string>('');
  const [quality, setQuality] = useState<number>(92);
  const [withWatermark, setWithWatermark] = useState<boolean>(true);

  const [historySet, setHistorySet] = useState<Set<string>>(loadSavedHistory);
  const [sessionItems, setSessionItems] = useState<ThermalPhotoItem[]>([]);
  const [modalIndex, setModalIndex] = useState<number>(-1);
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [loaderText, setLoaderText] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const equipmentInputRef = useRef<HTMLInputElement>(null);
  const observationInputRef = useRef<HTMLInputElement>(null);
  const fileInputMultipleRef = useRef<HTMLInputElement>(null);
  const fileInputFolderRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const sampleCounterRef = useRef<number>(0);
  const sessionItemsRef = useRef<ThermalPhotoItem[]>([]);
  const hasMountedConfigRef = useRef<boolean>(false);
  const reprocessJobIdRef = useRef<number>(0);

  useEffect(() => {
    sessionItemsRef.current = sessionItems;
  }, [sessionItems]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      sessionItemsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage('');
    }, 3200);
  }, []);

  const persistHistory = useCallback(
    (nextSet: Set<string>) => {
      setHistorySet(nextSet);
      try {
        localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(Array.from(nextSet)));
      } catch {
        showToast('Aviso: localStorage lleno o bloqueado.');
      }
    },
    [showToast]
  );

  const currentConfig: ExportConfig = {
    company,
    equipment,
    observation,
    quality,
    withWatermark,
  };

  // Persist editable company name
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COMPANY_KEY, company);
    } catch {
      // Ignore storage errors
    }
  }, [company]);

  // Debounced live reprocess when config changes and session has photos
  useEffect(() => {
    if (!hasMountedConfigRef.current) {
      hasMountedConfigRef.current = true;
      return;
    }
    if (sessionItemsRef.current.length === 0) return;

    const jobId = ++reprocessJobIdRef.current;
    const timer = window.setTimeout(async () => {
      const snapshot = [...sessionItemsRef.current];
      if (snapshot.length === 0) return;

      setIsProcessing(true);
      setLoaderText('Actualizando vista previa...');

      const configSnapshot: ExportConfig = {
        company,
        equipment,
        observation,
        quality,
        withWatermark,
      };

      const updatedItems: ThermalPhotoItem[] = [];
      for (const oldItem of snapshot) {
        if (reprocessJobIdRef.current !== jobId) {
          updatedItems.forEach((u) => URL.revokeObjectURL(u.url));
          return;
        }
        try {
          const updated = await convertBmpFile(oldItem.sourceFile, configSnapshot);
          updatedItems.push(updated);
        } catch {
          updatedItems.push(oldItem);
        }
      }

      if (reprocessJobIdRef.current !== jobId) {
        updatedItems.forEach((u) => {
          if (!snapshot.some((s) => s.url === u.url)) URL.revokeObjectURL(u.url);
        });
        return;
      }

      // Revoke superseded URLs
      snapshot.forEach((oldItem, i) => {
        if (updatedItems[i] && updatedItems[i].url !== oldItem.url) {
          URL.revokeObjectURL(oldItem.url);
        }
      });

      setSessionItems(updatedItems);
      setIsProcessing(false);
    }, 260);

    return () => window.clearTimeout(timer);
  }, [company, equipment, observation, quality, withWatermark]);

  const handleIncomingFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      const files = Array.from(fileList || []).filter(
        (f) => /\.bmp$/i.test(f.name) || f.type === 'image/bmp'
      );

      if (files.length === 0) {
        showToast('No se encontraron archivos .BMP válidos.');
        return;
      }

      const toImport: File[] = [];
      let skippedCount = 0;

      for (const f of files) {
        const sig = getFileSignature(f);
        if (historySet.has(sig)) {
          skippedCount++;
        } else {
          toImport.push(f);
        }
      }

      if (toImport.length === 0) {
        setStatusMessage(
          `Se omitieron ${skippedCount} archivo(s) porque ya estaban en el historial.`
        );
        showToast('Todos los archivos ya fueron importados antes.');
        return;
      }

      setIsProcessing(true);
      const nextHistory = new Set(historySet);
      const newlyConverted: ThermalPhotoItem[] = [];
      let errorCount = 0;

      const configSnapshot: ExportConfig = {
        company,
        equipment,
        observation,
        quality,
        withWatermark,
      };

      for (let i = 0; i < toImport.length; i++) {
        const f = toImport[i];
        setLoaderText(`Convirtiendo ${i + 1} de ${toImport.length}: ${f.name}`);
        try {
          const item = await convertBmpFile(f, configSnapshot);
          newlyConverted.push(item);
          nextHistory.add(item.id);
        } catch (err) {
          console.error('Error procesando', f.name, err);
          errorCount++;
        }
      }

      persistHistory(nextHistory);
      setSessionItems((prev) => [...prev, ...newlyConverted]);
      setIsProcessing(false);

      const parts = [`${newlyConverted.length} foto(s) convertida(s)`];
      if (skippedCount > 0) parts.push(`${skippedCount} omitida(s) por historial`);
      if (errorCount > 0) parts.push(`${errorCount} con error`);
      setStatusMessage(parts.join(' · '));
    },
    [company, equipment, observation, quality, withWatermark, historySet, persistHistory, showToast]
  );

  const handleLoadSampleBmps = async () => {
    const startIdx = sampleCounterRef.current;
    const sampleFiles = [
      createSampleThermalBmpFile(startIdx),
      createSampleThermalBmpFile(startIdx + 1),
    ];
    sampleCounterRef.current += 2;
    await handleIncomingFiles(sampleFiles);
  };

  const handleEquipChipClick = (preset: string) => {
    const val = `${preset} `;
    setEquipment(val);
    window.requestAnimationFrame(() => {
      const input = equipmentInputRef.current;
      if (input) {
        input.focus();
        if (typeof input.setSelectionRange === 'function') {
          input.setSelectionRange(val.length, val.length);
        }
      }
    });
  };

  const handleObsChipClick = (preset: string) => {
    const val = preset.slice(0, MAX_OBSERVATION_LENGTH);
    setObservation(val);
    window.requestAnimationFrame(() => {
      const input = observationInputRef.current;
      if (input) {
        input.focus();
        if (typeof input.setSelectionRange === 'function') {
          input.setSelectionRange(val.length, val.length);
        }
      }
    });
  };

  const triggerDownload = useCallback((item: ThermalPhotoItem) => {
    const a = document.createElement('a');
    a.href = item.url;
    a.download = item.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const handleDownloadAll = async () => {
    if (sessionItems.length === 0) return;
    showToast(`Iniciando descarga de ${sessionItems.length} archivo(s)...`);
    for (let i = 0; i < sessionItems.length; i++) {
      triggerDownload(sessionItems[i]);
      if (i < sessionItems.length - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
    }
  };

  const handleShareViaWhatsApp = useCallback(
    async (itemsToShare: ThermalPhotoItem[]) => {
      if (itemsToShare.length === 0) return;
      const files = itemsToShare.map((it) => it.jpgFile);
      const safeCompany = company.trim() || DEFAULT_COMPANY;
      const safeEquip = equipment.trim();
      const safeObs = observation.trim();
      const text = `Inspección termográfica - ${safeCompany}${
        safeEquip ? ` | Equipo: ${safeEquip}` : ''
      }${safeObs ? ` | Estado: ${safeObs}` : ''}`;

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files })
      ) {
        try {
          await navigator.share({
            files,
            title: 'Termografías UTi712S',
            text,
          });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
          showToast(
            'No se pudo compartir el lote completo. Prueba compartir de a una foto desde el visor o descárgalas primero.'
          );
          return;
        }
      }

      showToast(
        "Tu navegador no permite compartir archivos directo desde esta vista. Usa 'Descargar todas' y envíalas por WhatsApp."
      );
    },
    [company, equipment, observation, showToast]
  );

  const handleClearSession = () => {
    sessionItems.forEach((item) => URL.revokeObjectURL(item.url));
    setSessionItems([]);
    setStatusMessage('');
    setModalIndex(-1);
  };

  const handleConfirmResetHistory = () => {
    persistHistory(new Set());
    setStatusMessage('');
    setConfirmResetOpen(false);
    showToast('Historial reiniciado correctamente.');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleIncomingFiles(e.dataTransfer.files);
    }
  };

  const eqLower = equipment.trim().toLowerCase();
  const obsLower = observation.trim().toLowerCase();

  return (
    <div className="min-h-screen bg-[#090d13] text-[#f1f5f9]">
      {/* Hidden native inputs for USB OTG multi-file and folder import */}
      <input
        ref={fileInputMultipleRef}
        type="file"
        accept=".bmp,.BMP,image/bmp"
        multiple
        hidden
        onChange={(e) => {
          void handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputFolderRef}
        type="file"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        hidden
        onChange={(e) => {
          void handleIncomingFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Compact Top Header */}
      <header className="border-b border-[#1c2636] bg-[#0c111a]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#f97316] to-[#c2410c] flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Thermometer className="w-5 h-5 text-white" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
                TermoSync UTi712S
              </h1>
              <p className="text-xs text-slate-400 truncate">
                Importador Termográfico OTG · 100% Offline
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-4 text-xs text-slate-400 font-mono tabular-nums">
              <span>Exportación 2x</span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>
                Historial: <strong className="text-slate-200">{historySet.size}</strong>
              </span>
            </div>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace: Mobile 1-col -> Desktop 2-col Asymmetric Console */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:py-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Configuration, Import Controls & History */}
          <aside className="lg:col-span-5 xl:col-span-4 space-y-4 lg:sticky lg:top-6">
            {/* Company + Lot Configuration Panel */}
            <section className="rounded-2xl bg-[#111722] border border-[#222d3f] p-4 sm:p-5 space-y-5">
              {/* Editable Company */}
              <div>
                <label
                  htmlFor="companyInput"
                  className="block text-xs font-semibold text-slate-300 mb-2"
                >
                  Empresa (Editable)
                </label>
                <div className="relative flex items-center">
                  <input
                    id="companyInput"
                    type="text"
                    value={company}
                    maxLength={40}
                    autoComplete="off"
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full h-11 rounded-xl bg-[#182130] border border-[#283549] focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/25 text-[#fb923c] font-bold tracking-wide text-sm pl-3.5 pr-11 outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setCompany(DEFAULT_COMPANY)}
                    aria-label="Restablecer empresa a CONINGENIERÍA"
                    title="Restablecer a CONINGENIERÍA"
                    className="absolute right-1.5 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="h-px bg-[#1f293a]" />

              {/* Equipment Tag + Quick Touch Chips */}
              <div>
                <label
                  htmlFor="equipmentInput"
                  className="block text-xs font-semibold text-slate-300 mb-2"
                >
                  Etiqueta de Equipo (Opcional)
                </label>
                <div
                  className="flex flex-wrap gap-1.5 mb-2.5"
                  role="group"
                  aria-label="Equipos frecuentes"
                >
                  {EQUIPMENT_PRESETS.map((preset) => {
                    const pLower = preset.toLowerCase();
                    const active =
                      eqLower === pLower ||
                      eqLower.startsWith(`${pLower} `) ||
                      eqLower.startsWith(`${pLower}_`);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleEquipChipClick(preset)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors active:scale-[0.97] whitespace-nowrap cursor-pointer ${
                          active
                            ? 'border-[#f97316] bg-[#f97316]/15 text-[#fdba74]'
                            : 'border-[#283549] bg-[#182130] text-slate-200 hover:border-slate-500'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <div className="relative flex items-center">
                  <input
                    ref={equipmentInputRef}
                    id="equipmentInput"
                    type="text"
                    value={equipment}
                    maxLength={36}
                    autoComplete="off"
                    placeholder="ej. Motor 01, Tablero Principal"
                    onChange={(e) => setEquipment(e.target.value)}
                    className="w-full h-11 rounded-xl bg-[#182130] border border-[#283549] focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/25 text-slate-100 placeholder:text-slate-500 font-medium text-sm pl-3.5 pr-11 outline-none transition-colors"
                  />
                  {equipment && (
                    <button
                      type="button"
                      onClick={() => {
                        setEquipment('');
                        equipmentInputRef.current?.focus();
                      }}
                      aria-label="Limpiar etiqueta de equipo"
                      className="absolute right-1.5 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Short Observation (max 35 chars) + Status Quick Chips */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="observationInput"
                    className="text-xs font-semibold text-slate-300"
                  >
                    Observación corta (Opcional)
                  </label>
                  <span className="font-mono tabular-nums text-xs text-slate-400">
                    {observation.length}/{MAX_OBSERVATION_LENGTH}
                  </span>
                </div>

                <div
                  className="flex flex-wrap gap-1.5 mb-2.5"
                  role="group"
                  aria-label="Estados rápidos"
                >
                  {OBSERVATION_PRESETS.map((preset) => {
                    const pLower = preset.label.toLowerCase();
                    const active =
                      obsLower === pLower || obsLower.startsWith(`${pLower} `);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleObsChipClick(preset.label)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors active:scale-[0.97] whitespace-nowrap cursor-pointer ${
                          active
                            ? 'border-[#f97316] bg-[#f97316]/15 text-[#fdba74]'
                            : 'border-[#283549] bg-[#182130] text-slate-200 hover:border-slate-500'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: preset.dotColor }}
                          aria-hidden="true"
                        />
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative flex items-center">
                  <input
                    ref={observationInputRef}
                    id="observationInput"
                    type="text"
                    value={observation}
                    maxLength={MAX_OBSERVATION_LENGTH}
                    autoComplete="off"
                    placeholder="ej. Normal, Punto caliente, Revisar..."
                    onChange={(e) =>
                      setObservation(e.target.value.slice(0, MAX_OBSERVATION_LENGTH))
                    }
                    className="w-full h-11 rounded-xl bg-[#182130] border border-[#283549] focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/25 text-slate-100 placeholder:text-slate-500 font-medium text-sm pl-3.5 pr-11 outline-none transition-colors"
                  />
                  {observation && (
                    <button
                      type="button"
                      onClick={() => {
                        setObservation('');
                        observationInputRef.current?.focus();
                      }}
                      aria-label="Limpiar observación"
                      className="absolute right-1.5 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="h-px bg-[#1f293a]" />

              {/* JPG Quality Slider */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="qualityInput"
                    className="text-xs font-semibold text-slate-300"
                  >
                    Calidad JPG (Exportación 2x)
                  </label>
                  <span className="font-mono tabular-nums text-xs font-bold text-[#fb923c]">
                    {quality}%
                  </span>
                </div>
                <input
                  id="qualityInput"
                  type="range"
                  min={50}
                  max={100}
                  step={1}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full thermal-range cursor-pointer"
                />
              </div>

              {/* Industrial Watermark Switch */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-100">
                    Marca de agua industrial
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Franja inferior externa #111111 nítida 2x (no tapa la foto)
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={withWatermark}
                  aria-label="Activar marca de agua industrial"
                  onClick={() => setWithWatermark((prev) => !prev)}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    withWatermark
                      ? 'bg-[#f97316] border-[#f97316]'
                      : 'bg-[#182130] border-[#2c3a50]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      withWatermark ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Live Adaptive Band Preview */}
              <WatermarkPreviewStrip config={currentConfig} />
            </section>

            {/* Primary USB OTG Import Actions */}
            <section
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border p-3 space-y-2.5 transition-colors ${
                isDragging
                  ? 'border-[#f97316] bg-[#f97316]/10'
                  : 'border-[#222d3f] bg-[#111722]'
              }`}
            >
              <button
                type="button"
                onClick={() => fileInputMultipleRef.current?.click()}
                className="w-full min-h-[58px] px-4 py-3.5 rounded-xl bg-gradient-to-r from-[#f97316] to-[#ea580c] hover:brightness-105 text-white text-sm sm:text-base font-bold flex items-center justify-center gap-2.5 shadow-lg shadow-orange-950/40 active:scale-[0.985] transition-all cursor-pointer"
              >
                <Upload className="w-5 h-5 shrink-0" strokeWidth={2.3} />
                <span>Seleccionar Fotos .BMP (USB OTG)</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputFolderRef.current?.click()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-dashed border-[#34445c] hover:border-slate-400 bg-[#151d2a] hover:bg-[#1a2434] text-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 shrink-0 text-slate-400" />
                <span>O seleccionar carpeta completa</span>
              </button>
            </section>

            {/* History Bar */}
            <section className="rounded-xl bg-[#111722] border border-[#222d3f] px-4 py-3 flex items-center justify-between gap-3">
              <div className="text-xs text-slate-400">
                Historial:{' '}
                <strong className="font-mono tabular-nums text-slate-100">
                  {historySet.size}
                </strong>{' '}
                {historySet.size === 1 ? 'archivo importado' : 'archivos importados'}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (historySet.size === 0) {
                    showToast('El historial ya está vacío.');
                    return;
                  }
                  setConfirmResetOpen(true);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Reiniciar historial
              </button>
            </section>
          </aside>

          {/* RIGHT COLUMN: Status, Batch Export & Converted Gallery */}
          <section className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Processing Indicator */}
            {isProcessing && (
              <div className="rounded-xl bg-[#151e2c] border border-[#f97316]/60 px-4 py-3 flex items-center gap-3 text-sm font-semibold text-orange-200">
                <Loader2 className="w-4 h-4 animate-spin text-[#f97316] shrink-0" />
                <span className="truncate">{loaderText || 'Procesando imágenes .BMP...'}</span>
              </div>
            )}

            {/* Status Summary */}
            {statusMessage && (
              <div className="rounded-xl bg-[#f97316]/10 border border-[#f97316]/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm font-medium text-orange-200">
                <span>{statusMessage}</span>
                <button
                  type="button"
                  onClick={() => setStatusMessage('')}
                  aria-label="Ocultar aviso"
                  className="text-orange-300/70 hover:text-orange-100 p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Batch Actions Bar & Section Header */}
            {sessionItems.length > 0 && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => void handleDownloadAll()}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#1a2333] hover:bg-[#222e42] border border-[#2f3e56] text-white text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Descargar todas ({sessionItems.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareViaWhatsApp(sessionItems)}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#25d366] hover:bg-[#20bd5a] text-[#041d11] text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>Enviar lote por WhatsApp</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <h2 className="text-xs font-semibold text-slate-400 font-mono tabular-nums">
                    {sessionItems.length}{' '}
                    {sessionItems.length === 1 ? 'foto convertida' : 'fotos convertidas'} · JPG 2x
                  </h2>
                  <button
                    type="button"
                    onClick={handleClearSession}
                    className="min-h-[36px] px-3 py-1 rounded-lg border border-[#253145] hover:border-slate-500 text-slate-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpiar vista</span>
                  </button>
                </div>
              </div>
            )}

            {/* Empty State or Responsive Thermal Gallery Grid */}
            {sessionItems.length === 0 ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`rounded-2xl border border-dashed p-8 sm:p-12 text-center transition-colors ${
                  isDragging
                    ? 'border-[#f97316] bg-[#f97316]/10'
                    : 'border-[#253145] bg-[#111722]/70'
                }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-[#182130] border border-[#283549] text-slate-400 flex items-center justify-center mx-auto mb-4">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-slate-100">
                  Sin termografías en vista previa
                </h2>
                <p className="text-sm text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
                  Conecta tu cámara UNI-T UTi712S por USB OTG, selecciona o arrastra los
                  archivos <span className="font-mono text-slate-200">.BMP</span> para
                  convertirlos a JPG 2x con franja industrial adaptativa.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputMultipleRef.current?.click()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1c2638] hover:bg-[#243147] border border-[#31415a] text-slate-100 text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#f97316]" />
                    <span>Importar .BMP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLoadSampleBmps()}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[#283549] hover:border-slate-500 text-slate-300 hover:text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Thermometer className="w-4 h-4 text-slate-400" />
                    <span>Cargar 2 BMP de prueba</span>
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="grid grid-cols-2 sm:grid-cols-3 gap-3.5"
                aria-live="polite"
              >
                {sessionItems.map((item, idx) => (
                  <article
                    key={item.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => setModalIndex(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setModalIndex(idx);
                      }
                    }}
                    className="group rounded-xl bg-[#111722] border border-[#222d3f] hover:border-[#f97316]/70 overflow-hidden flex flex-col text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f97316] cursor-pointer"
                  >
                    <div className="relative w-full aspect-[4/3] bg-[#06090e] overflow-hidden">
                      <img
                        src={item.url}
                        alt={item.filename}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain block transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    </div>
                    <div className="p-2.5 sm:p-3 space-y-1">
                      <div
                        className="text-xs font-semibold text-slate-100 truncate font-mono"
                        title={item.filename}
                      >
                        {item.filename}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                        <span className="truncate">
                          {formatTimestampDisplay(item.timestamp)}
                        </span>
                        <span className="shrink-0">{formatBytes(item.sizeBytes)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {item.width}×{item.height} px
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Fullscreen Photo Inspection Modal */}
      <PhotoModal
        items={sessionItems}
        currentIndex={modalIndex}
        onClose={() => setModalIndex(-1)}
        onNavigate={setModalIndex}
        onDownload={triggerDownload}
        onShare={(item) => void handleShareViaWhatsApp([item])}
      />

      {/* In-App Confirmation Dialog for History Reset */}
      <ConfirmDialog
        open={confirmResetOpen}
        title="Reiniciar historial"
        description={`¿Deseas borrar el registro de ${historySet.size} archivo(s) importado(s)? Esto permitirá volver a importar archivos .BMP previamente procesados.`}
        confirmLabel="Reiniciar"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={handleConfirmResetHistory}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 bottom-5 -translate-x-1/2 z-50 max-w-[92vw] rounded-xl bg-[#1a2333] border border-[#32425c] px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-100 shadow-2xl text-center"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
