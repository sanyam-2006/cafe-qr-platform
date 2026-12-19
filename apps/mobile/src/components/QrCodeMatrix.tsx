import { useMemo } from 'react';
import { View } from 'react-native';
import QRCode from 'qrcode';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
}

export function QrCodeMatrix({ value, size = 148 }: QrCodeMatrixProps) {
  const matrix = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const rows: boolean[][] = [];
    for (let r = 0; r < count; r += 1) {
      const row: boolean[] = [];
      for (let c = 0; c < count; c += 1) {
        row.push(Boolean(qr.modules.get(r, c)));
      }
      rows.push(row);
    }
    return { count, rows };
  }, [value]);

  const cellSize = Math.floor(size / matrix.count);
  const actualSize = cellSize * matrix.count;

  return (
    <View
      style={{
        padding: 8,
        backgroundColor: '#ffffff',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#e7e5e4',
        alignSelf: 'center',
      }}
    >
      <View style={{ width: actualSize, height: actualSize }}>
        {matrix.rows.map((row, rIdx) => (
          <View key={rIdx} style={{ flexDirection: 'row' }}>
            {row.map((dark, cIdx) => (
              <View
                key={cIdx}
                style={{
                  width: cellSize,
                  height: cellSize,
                  backgroundColor: dark ? '#111827' : '#ffffff',
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
