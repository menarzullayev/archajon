import { useMemo } from 'react';
import { qrMatrix, qrPath } from '../flows/qr.ts';

/** Inline SVG QR code on a white card (dark-on-white scans in every theme), with a 4-module quiet zone. */
export default function QrCode({ value, label }: { value: string; label: string }) {
  const m = useMemo(() => qrMatrix(value), [value]);
  const n = m.length + 8;
  return (
    <svg role="img" data-name="qr-code.image" aria-label={label} viewBox={`-4 -4 ${n} ${n}`} shapeRendering="crispEdges" className="mx-auto h-44 w-44 rounded-(--radius-base) bg-white">
      <path d={qrPath(m)} fill="#000" />
    </svg>
  );
}
