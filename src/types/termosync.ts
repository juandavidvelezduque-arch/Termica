export interface ExportConfig {
  company: string;
  equipment: string;
  observation: string;
  quality: number;
  withWatermark: boolean;
}

export interface ThermalPhotoItem {
  id: string;
  sourceFile: File;
  jpgFile: File;
  url: string;
  filename: string;
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  sizeBytes: number;
  timestamp: number;
}

export interface ObservationPreset {
  label: string;
  dotColor: string;
  tone: 'green' | 'yellow' | 'red';
}

export const EQUIPMENT_PRESETS: readonly string[] = [
  'Tablero',
  'Motor',
  'Bomba',
  'Variador',
  'Soplador',
] as const;

export const OBSERVATION_PRESETS: readonly ObservationPreset[] = [
  { label: 'Normal', dotColor: '#22c55e', tone: 'green' },
  { label: 'Revisar', dotColor: '#facc15', tone: 'yellow' },
  { label: 'Punto caliente', dotColor: '#ef4444', tone: 'red' },
  { label: 'Alerta', dotColor: '#ef4444', tone: 'red' },
] as const;

export const DEFAULT_COMPANY = 'CONINGENIERÍA';
export const MAX_OBSERVATION_LENGTH = 35;
export const STORAGE_HISTORY_KEY = 'termosync_uti712s_history_v1';
export const STORAGE_COMPANY_KEY = 'termosync_uti712s_company_v1';
