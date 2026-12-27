import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeBox({ value, size = 240, className = '' }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#141229',
        light: '#FFFDF7',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-2xl bg-parchment-50 text-indigoInk-800 ${className}`}
        style={{ width: size, height: size }}
      >
        <span className="text-sm font-semibold">QR…</span>
      </div>
    );
  }

  return (
    <div
      className={`rounded-3xl bg-parchment-50 p-3 shadow-2xl ring-4 ring-marigold-400/70 ${className}`}
      style={{ width: size + 24, height: size + 24 }}
    >
      <img
        src={dataUrl}
        alt={`Scan to join ${value}`}
        width={size}
        height={size}
        className="block h-full w-full rounded-xl"
      />
    </div>
  );
}
