import { useMemo } from 'react';
import QRCode from 'qrcode';

export function QrCode({ value, label }: { value: string; label: string }) {
  const modules = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const data = qr.modules.data;
      const cells: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          if (data[y * size + x]) cells.push({ x, y });
        }
      }
      return { size, cells };
    } catch {
      return null;
    }
  }, [value]);

  if (!modules) {
    return (
      <div
        role="img"
        aria-label={label}
        className="grid h-[156px] w-[156px] place-items-center rounded-[8px] border border-[var(--border)] bg-white p-2 text-center text-[10px] text-[#0F172A]"
      >
        QR no disponible
      </div>
    );
  }

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${modules.size} ${modules.size}`}
      width={156}
      height={156}
      className="rounded-[8px] border border-[var(--border)] bg-white p-2"
    >
      <g fill="#0F172A">
        {modules.cells.map((cell) => (
          <rect key={`${cell.x}-${cell.y}`} x={cell.x} y={cell.y} width={1.05} height={1.05} />
        ))}
      </g>
    </svg>
  );
}
