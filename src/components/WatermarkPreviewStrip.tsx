import { DEFAULT_COMPANY, ExportConfig, MAX_OBSERVATION_LENGTH } from '../types/termosync';
import { getObservationColor } from '../utils/bmpProcessor';

interface WatermarkPreviewStripProps {
  config: ExportConfig;
}

export function WatermarkPreviewStrip({ config }: WatermarkPreviewStripProps) {
  const companyText = (config.company.trim() || DEFAULT_COMPANY).toUpperCase();
  const equipText = config.equipment.trim();
  const obsText = config.observation.trim().slice(0, MAX_OBSERVATION_LENGTH);
  const hasObs = obsText.length > 0;
  const dotColor = getObservationColor(obsText);

  return (
    <div className="pt-2">
      <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
        <span className="font-medium text-slate-300">Vista previa de franja</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-400">
          {config.withWatermark
            ? hasObs
              ? '~16% · 2 líneas · 2x'
              : '~11% · 1 línea · 2x'
            : 'Desactivada · 2x directa'}
        </span>
      </div>

      {config.withWatermark ? (
        <div className="rounded-lg overflow-hidden border border-[#243044] bg-[#111111]">
          <div className="h-[2px] bg-white/15" />
          <div className={`px-3.5 ${hasObs ? 'py-2.5 space-y-1.5' : 'py-3'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-bold tracking-wide text-slate-50 truncate">
                {companyText}
              </span>
              {equipText && (
                <span className="text-[13px] font-semibold text-[#fb923c] truncate text-right shrink-0 max-w-[52%]">
                  {equipText}
                </span>
              )}
            </div>
            {hasObs && (
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span className="text-[12px] font-semibold text-slate-200 truncate">
                  {obsText}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-[#243044] bg-[#0c1119] px-3.5 py-2.5 text-xs text-slate-400">
          Se exportará la termografía escalada 2x sin franja inferior.
        </div>
      )}
    </div>
  );
}
