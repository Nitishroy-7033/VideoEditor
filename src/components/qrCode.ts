// A QR code as one path for an <svg>.
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** One path for all dark squares, with the empty border that a scanner needs. */
export function useQrCode(text?: string) {
  return useMemo(() => {
    if (!text) return null;
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { d, side: n + 8 };
  }, [text]);
}
