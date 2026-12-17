import {
  DEFAULT_COMPANY,
  ExportConfig,
  MAX_OBSERVATION_LENGTH,
  ThermalPhotoItem,
} from '../types/termosync';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getFileSignature(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function getObservationColor(obsText: string): string {
  const lower = obsText.trim().toLowerCase();
  if (lower.includes('normal')) return '#22c55e';
  if (lower.includes('revisar')) return '#facc15';
  if (lower.includes('punto caliente') || lower.includes('alerta')) return '#ef4444';
  return '#f8fafc';
}

/**
 * Uses strictly file.lastModified; never the current device clock.
 */
export function formatTimestampForFilename(lastModified: number): string {
  if (typeof lastModified !== 'number' || !Number.isFinite(lastModified) || lastModified <= 0) {
    return '00000000_0000';
  }
  const d = new Date(lastModified);
  return (
    String(d.getFullYear()) +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    '_' +
    pad2(d.getHours()) +
    pad2(d.getMinutes())
  );
}

export function formatTimestampDisplay(lastModified: number): string {
  if (typeof lastModified !== 'number' || !Number.isFinite(lastModified) || lastModified <= 0) {
    return '--/--/---- --:--';
  }
  const d = new Date(lastModified);
  return (
    pad2(d.getDate()) +
    '/' +
    pad2(d.getMonth() + 1) +
    '/' +
    d.getFullYear() +
    ' ' +
    pad2(d.getHours()) +
    ':' +
    pad2(d.getMinutes())
  );
}

export function sanitizePart(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function buildOutputFilename(
  originalName: string,
  lastModified: number,
  company: string,
  equipment: string
): string {
  const rawCompany = company.trim() || DEFAULT_COMPANY;
  let companyPart = sanitizePart(rawCompany);
  if (!companyPart || companyPart.toUpperCase() === 'CONINGENIERIA') {
    companyPart = 'Coningenieria';
  }

  const equipPart = sanitizePart(equipment.trim());
  const datePart = formatTimestampForFilename(lastModified);

  const baseOriginal = originalName.replace(/\.bmp$/i, '');
  const origPart = sanitizePart(baseOriginal) || 'Termo';

  const parts = [companyPart];
  if (equipPart) parts.push(equipPart);
  parts.push(datePart, origPart);

  return `${parts.join('_')}.jpg`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Pure-JS BMP fallback decoder supporting 8, 16 (555 & bitfields), 24, and 32 bpp.
 */
export async function decodeBmpFallback(file: File): Promise<HTMLCanvasElement> {
  const buffer = await file.arrayBuffer();
  const dv = new DataView(buffer);
  if (dv.byteLength < 54 || dv.getUint16(0, true) !== 0x4d42) {
    throw new Error('Archivo BMP no válido');
  }

  const pixelOffset = dv.getUint32(10, true);
  const dibSize = dv.getUint32(14, true);
  const width = dv.getInt32(18, true);
  const rawHeight = dv.getInt32(22, true);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = dv.getUint16(28, true);
  const compression = dv.getUint32(30, true);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D no disponible');
  const imgData = ctx.createImageData(width, height);
  const out = imgData.data;

  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;

  let palette: Uint8Array | null = null;
  if (bpp <= 8) {
    const paletteOffset = 14 + dibSize;
    const colorsUsed = dv.getUint32(46, true) || 1 << bpp;
    palette = new Uint8Array(colorsUsed * 4);
    for (let i = 0; i < colorsUsed; i++) {
      const p = paletteOffset + i * 4;
      palette[i * 4] = dv.getUint8(p + 2);
      palette[i * 4 + 1] = dv.getUint8(p + 1);
      palette[i * 4 + 2] = dv.getUint8(p);
      palette[i * 4 + 3] = 255;
    }
  }

  let rMask = 0x7c00;
  let gMask = 0x03e0;
  let bMask = 0x001f;
  let rShift = 10;
  let gShift = 5;
  let bShift = 0;
  let rBits = 5;
  let gBits = 5;
  let bBits = 5;

  if (bpp === 16 && compression === 3 && dibSize >= 52) {
    rMask = dv.getUint32(54, true);
    gMask = dv.getUint32(58, true);
    bMask = dv.getUint32(62, true);
    const countBits = (m: number): [number, number] => {
      let s = 0;
      let b = 0;
      if (!m) return [0, 1];
      let mask = m;
      while ((mask & 1) === 0) {
        mask >>>= 1;
        s++;
      }
      while ((mask & 1) === 1) {
        mask >>>= 1;
        b++;
      }
      return [s, b];
    };
    [rShift, rBits] = countBits(rMask);
    [gShift, gBits] = countBits(gMask);
    [bShift, bBits] = countBits(bMask);
  }

  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const rowStart = pixelOffset + srcY * rowStride;

    for (let x = 0; x < width; x++) {
      const dstIdx = (y * width + x) * 4;

      if (bpp === 24) {
        const p = rowStart + x * 3;
        out[dstIdx] = dv.getUint8(p + 2);
        out[dstIdx + 1] = dv.getUint8(p + 1);
        out[dstIdx + 2] = dv.getUint8(p);
        out[dstIdx + 3] = 255;
      } else if (bpp === 32) {
        const p = rowStart + x * 4;
        out[dstIdx] = dv.getUint8(p + 2);
        out[dstIdx + 1] = dv.getUint8(p + 1);
        out[dstIdx + 2] = dv.getUint8(p);
        out[dstIdx + 3] = 255;
      } else if (bpp === 16) {
        const val = dv.getUint16(rowStart + x * 2, true);
        const r = (val & rMask) >>> rShift;
        const g = (val & gMask) >>> gShift;
        const b = (val & bMask) >>> bShift;
        out[dstIdx] = Math.round((r * 255) / ((1 << rBits) - 1));
        out[dstIdx + 1] = Math.round((g * 255) / ((1 << gBits) - 1));
        out[dstIdx + 2] = Math.round((b * 255) / ((1 << bBits) - 1));
        out[dstIdx + 3] = 255;
      } else if (bpp === 8 && palette) {
        const idx = dv.getUint8(rowStart + x) * 4;
        out[dstIdx] = palette[idx];
        out[dstIdx + 1] = palette[idx + 1];
        out[dstIdx + 2] = palette[idx + 2];
        out[dstIdx + 3] = 255;
      } else {
        throw new Error(`Formato BMP no soportado (${bpp} bpp)`);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export async function decodeImageToCanvas(file: File): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        return c;
      }
      bmp.close();
    } catch {
      // Fallback below
    }
  }

  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        return c;
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Fallback below
  }

  return decodeBmpFallback(file);
}

/**
 * Scales the original thermal image 2x (e.g., 320x240 -> 640px wide, 240x320 -> 480px wide)
 * before rendering the adaptive #111111 bottom band:
 *  - Without observation: ~11% height, 1 centered line (Company left + Equipment right)
 *  - With observation: ~16% height, 2 lines (top: Company + Equipment; bottom: colored dot + Observation)
 */
export function buildExportCanvas(
  sourceCanvas: HTMLCanvasElement,
  config: ExportConfig
): HTMLCanvasElement {
  const SCALE = 2;
  const imgW = sourceCanvas.width * SCALE;
  const imgH = sourceCanvas.height * SCALE;

  if (!config.withWatermark) {
    const plainCanvas = document.createElement('canvas');
    plainCanvas.width = imgW;
    plainCanvas.height = imgH;
    const pCtx = plainCanvas.getContext('2d');
    if (pCtx) {
      pCtx.imageSmoothingEnabled = true;
      pCtx.imageSmoothingQuality = 'high';
      pCtx.drawImage(sourceCanvas, 0, 0, imgW, imgH);
    }
    return plainCanvas;
  }

  const companyText = (config.company.trim() || DEFAULT_COMPANY).toUpperCase();
  const equipText = config.equipment.trim();
  const obsText = config.observation.trim().slice(0, MAX_OBSERVATION_LENGTH);
  const hasObs = obsText.length > 0;

  const bandHeight = hasObs
    ? Math.max(76, Math.round(imgH * 0.16))
    : Math.max(52, Math.round(imgH * 0.11));

  const sepHeight = Math.max(2, Math.round(imgW / 320));
  const padX = Math.max(16, Math.round(imgW * 0.032));
  const minGap = Math.max(20, Math.round(imgW * 0.045));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = imgW;
  outCanvas.height = imgH + bandHeight;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return outCanvas;

  // 1. Draw intact 2x scaled thermal image on top
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, imgW, imgH);

  // 2. Solid #111111 industrial band below
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, imgH, imgW, bandHeight);

  // 3. Subtle separator line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, imgH, imgW, sepHeight);

  const contentTop = imgH + sepHeight;
  const contentHeight = bandHeight - sepHeight;
  ctx.textBaseline = 'middle';

  const setFont = (size: number, weight: number) => {
    ctx.font = `${weight} ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
  };

  const fitText = (text: string, maxW: number, size: number, weight: number): string => {
    setFont(size, weight);
    let out = text;
    while (ctx.measureText(out).width > maxW && out.length > 3) {
      out = `${out.slice(0, -2)}…`;
    }
    return out;
  };

  const maxTopFont = hasObs
    ? Math.max(18, Math.min(Math.round(imgW * 0.035), Math.round(contentHeight * 0.28)))
    : Math.max(18, Math.min(Math.round(imgW * 0.036), Math.round(contentHeight * 0.42)));
  const minTopFont = Math.max(15, Math.round(imgW * 0.025));

  let topFont = maxTopFont;
  for (let s = maxTopFont; s >= minTopFont; s--) {
    setFont(s, 700);
    const leftW = ctx.measureText(companyText).width;
    if (!equipText) {
      if (leftW + padX * 2 <= imgW) {
        topFont = s;
        break;
      }
    } else {
      setFont(s, 600);
      const rightW = ctx.measureText(equipText).width;
      if (leftW + rightW + padX * 2 + minGap <= imgW) {
        topFont = s;
        break;
      }
    }
    topFont = s;
  }

  const drawHeaderLine = (lineY: number) => {
    if (!equipText) {
      const safeComp = fitText(companyText, imgW - padX * 2, topFont, 700);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(safeComp, padX, lineY);
    } else {
      setFont(topFont, 600);
      let rightW = ctx.measureText(equipText).width;
      const maxRightW = (imgW - padX * 2 - minGap) * 0.52;
      const safeEquip =
        rightW > maxRightW ? fitText(equipText, maxRightW, topFont, 600) : equipText;
      setFont(topFont, 600);
      rightW = ctx.measureText(safeEquip).width;

      const maxLeftW = Math.max(40, imgW - padX * 2 - minGap - rightW);
      const safeComp = fitText(companyText, maxLeftW, topFont, 700);

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(safeComp, padX, lineY);

      ctx.fillStyle = '#fb923c';
      ctx.textAlign = 'right';
      ctx.fillText(safeEquip, imgW - padX, lineY);
    }
  };

  if (!hasObs) {
    drawHeaderLine(contentTop + contentHeight / 2);
  } else {
    const line1Y = contentTop + contentHeight * 0.33;
    const line2Y = contentTop + contentHeight * 0.72;

    drawHeaderLine(line1Y);

    const obsFont = Math.max(
      15,
      Math.min(Math.round(topFont * 0.92), Math.round(contentHeight * 0.27))
    );
    const dotRadius = Math.max(5, Math.round(obsFont * 0.28));
    const dotGap = Math.max(8, Math.round(obsFont * 0.45));
    const dotCenterX = padX + dotRadius;

    ctx.beginPath();
    ctx.arc(dotCenterX, line2Y, dotRadius, 0, Math.PI * 2);
    ctx.fillStyle = getObservationColor(obsText);
    ctx.fill();

    const obsStartX = padX + dotRadius * 2 + dotGap;
    const maxObsW = imgW - obsStartX - padX;
    const safeObs = fitText(obsText, maxObsW, obsFont, 600);

    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText(safeObs, obsStartX, line2Y);
  }

  return outCanvas;
}

export async function convertBmpFile(
  file: File,
  config: ExportConfig
): Promise<ThermalPhotoItem> {
  const sourceCanvas = await decodeImageToCanvas(file);
  const originalLastModified = file.lastModified;

  const finalCanvas = buildExportCanvas(sourceCanvas, config);

  const clampedQuality = Math.min(100, Math.max(50, Number(config.quality) || 92)) / 100;
  const filename = buildOutputFilename(
    file.name,
    originalLastModified,
    config.company,
    config.equipment
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Error al generar JPG'))),
      'image/jpeg',
      clampedQuality
    );
  });

  const jpgFile = new File([blob], filename, {
    type: 'image/jpeg',
    lastModified: originalLastModified,
  });
  const url = URL.createObjectURL(blob);

  return {
    id: getFileSignature(file),
    sourceFile: file,
    jpgFile,
    url,
    filename,
    sourceWidth: sourceCanvas.width,
    sourceHeight: sourceCanvas.height,
    width: finalCanvas.width,
    height: finalCanvas.height,
    sizeBytes: blob.size,
    timestamp: originalLastModified,
  };
}

/**
 * Generates an authentic 24-bit .BMP File mimicking UNI-T UTi712S thermal camera output
 * (320x240 landscape or 240x320 portrait) for instant testing without an OTG device connected.
 */
function ironbowColor(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  const stops: Array<[number, number, number, number]> = [
    [0.0, 10, 8, 36],
    [0.2, 58, 12, 114],
    [0.42, 148, 22, 118],
    [0.62, 222, 68, 42],
    [0.82, 250, 168, 24],
    [0.95, 255, 236, 130],
    [1.0, 255, 255, 248],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, r0, g0, b0] = stops[i];
    const [p1, r1, g1, b1] = stops[i + 1];
    if (v >= p0 && v <= p1) {
      const f = (v - p0) / (p1 - p0 || 1);
      return [
        Math.round(r0 + (r1 - r0) * f),
        Math.round(g0 + (g1 - g0) * f),
        Math.round(b0 + (b1 - b0) * f),
      ];
    }
  }
  return [255, 255, 248];
}

function encodeCanvasTo24BitBmp(canvas: HTMLCanvasElement): ArrayBuffer {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D no disponible');
  const rgba = ctx.getImageData(0, 0, width, height).data;

  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // BITMAPFILEHEADER
  dv.setUint16(0, 0x4d42, true); // 'BM'
  dv.setUint32(2, fileSize, true);
  dv.setUint32(6, 0, true);
  dv.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true); // bottom-up
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(30, 0, true);
  dv.setUint32(34, pixelArraySize, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);
  dv.setUint32(46, 0, true);
  dv.setUint32(50, 0, true);

  for (let y = 0; y < height; y++) {
    const bmpRow = height - 1 - y;
    const rowStart = 54 + bmpRow * rowSize;
    for (let x = 0; x < width; x++) {
      const srcIdx = (y * width + x) * 4;
      const dstIdx = rowStart + x * 3;
      bytes[dstIdx] = rgba[srcIdx + 2]; // B
      bytes[dstIdx + 1] = rgba[srcIdx + 1]; // G
      bytes[dstIdx + 2] = rgba[srcIdx]; // R
    }
  }

  return buffer;
}

export function createSampleThermalBmpFile(index: number): File {
  const isPortrait = index % 3 === 2;
  const width = isPortrait ? 240 : 320;
  const height = isPortrait ? 320 : 240;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  // Different synthetic thermal signatures: motor bearing, breaker terminal, pump housing
  const hotspots: Array<{ cx: number; cy: number; rx: number; ry: number; intensity: number }> =
    index % 3 === 0
      ? [
          { cx: width * 0.44, cy: height * 0.52, rx: width * 0.22, ry: height * 0.24, intensity: 0.72 },
          { cx: width * 0.58, cy: height * 0.48, rx: width * 0.08, ry: height * 0.1, intensity: 0.98 },
          { cx: width * 0.3, cy: height * 0.54, rx: width * 0.12, ry: height * 0.14, intensity: 0.48 },
        ]
      : index % 3 === 1
        ? [
            { cx: width * 0.32, cy: height * 0.42, rx: width * 0.07, ry: height * 0.18, intensity: 0.65 },
            { cx: width * 0.5, cy: height * 0.4, rx: width * 0.07, ry: height * 0.18, intensity: 0.99 },
            { cx: width * 0.68, cy: height * 0.42, rx: width * 0.07, ry: height * 0.18, intensity: 0.56 },
          ]
        : [
            { cx: width * 0.48, cy: height * 0.46, rx: width * 0.25, ry: height * 0.18, intensity: 0.78 },
            { cx: width * 0.54, cy: height * 0.34, rx: width * 0.1, ry: height * 0.09, intensity: 0.95 },
          ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let temp = 0.14 + 0.05 * Math.sin(x * 0.04) * Math.cos(y * 0.05);
      for (const hs of hotspots) {
        const dx = (x - hs.cx) / hs.rx;
        const dy = (y - hs.cy) / hs.ry;
        const dist2 = dx * dx + dy * dy;
        temp = Math.max(temp, hs.intensity * Math.exp(-dist2 * 1.15));
      }
      const [r, g, b] = ironbowColor(temp);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Draw UTi712S-style HUD overlay (crosshair, max/min temp, right color bar)
  const barW = 10;
  const barX = width - 16;
  const barTop = 26;
  const barH = height - 52;
  for (let y = 0; y < barH; y++) {
    const [r, g, b] = ironbowColor(1 - y / barH);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(barX, barTop + y, barW, 1);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barTop, barW, barH);

  // Center crosshair
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx, cy + 8);
  ctx.stroke();

  // Hotspot marker
  const hot = hotspots[1] || hotspots[0];
  ctx.strokeStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(hot.cx - 6, hot.cy - 6);
  ctx.lineTo(hot.cx + 6, hot.cy + 6);
  ctx.moveTo(hot.cx + 6, hot.cy - 6);
  ctx.lineTo(hot.cx - 6, hot.cy + 6);
  ctx.stroke();

  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#ffffff';
  const maxTemp = index % 3 === 1 ? '84.6°C' : index % 3 === 0 ? '67.2°C' : '52.8°C';
  const minTemp = '23.4°C';
  ctx.fillText(`MAX ${maxTemp}`, 8, 16);
  ctx.fillText(`E=0.95`, 8, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText(maxTemp, width - 6, 16);
  ctx.fillText(minTemp, width - 6, height - 8);

  const bmpBuffer = encodeCanvasTo24BitBmp(canvas);
  const sampleNum = String(index + 1).padStart(4, '0');
  const sampleTimestamp = Date.now() - (index + 1) * 180_000;
  return new File([bmpBuffer], `UTi712S_${sampleNum}.BMP`, {
    type: 'image/bmp',
    lastModified: sampleTimestamp,
  });
}
