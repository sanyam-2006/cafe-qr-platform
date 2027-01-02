import zlib from 'node:zlib';
import {
  getOrderInvoiceNumber,
  type AnalyticsPeriod,
} from '@cafe-qr/shared';
import type { CustomerStreak, Order, OrderItem } from '@prisma/client';
import { buildAnalyticsSummary } from './analytics';

export type OrderWithDetails = Order & {
  items: OrderItem[];
  restaurant?: {
    name: string;
    restaurantCode: string;
    currencySymbol: string;
  };
};

interface ZipEntry {
  name: string;
  data: Buffer;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed);
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(8, 8); // compression method: deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, compressed);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function colLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

type CellValue = string | number | boolean | null | undefined;

interface XlsxSheet {
  name: string;
  headers: string[];
  rows: CellValue[][];
  colWidths?: number[];
}

function buildWorksheetXml(sheet: XlsxSheet): string {
  const widths =
    sheet.colWidths ??
    sheet.headers.map((h, idx) => {
      let maxLen = h.length;
      for (const row of sheet.rows) {
        const val = row[idx];
        const len = val == null ? 0 : String(val).length;
        if (len > maxLen) maxLen = len;
      }
      return Math.min(48, Math.max(12, maxLen + 4));
    });

  const colsXml = widths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
    )
    .join('');

  const buildRow = (cells: CellValue[], rowNum: number, isHeader = false) => {
    const cellXml = cells
      .map((val, colIdx) => {
        const ref = `${colLetter(colIdx)}${rowNum}`;
        const styleAttr = isHeader ? ' s="1"' : '';
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
        }
        const str = val == null ? '' : String(val);
        return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(
          str,
        )}</t></is></c>`;
      })
      .join('');
    return `<row r="${rowNum}">${cellXml}</row>`;
  };

  const rowsXml = [
    buildRow(sheet.headers, 1, true),
    ...sheet.rows.map((row, idx) => buildRow(row, idx + 2, false)),
  ].join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

export function buildXlsxWorkbook(sheets: XlsxSheet[]): Buffer {
  const safeSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: s.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${idx + 1}`,
  }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ')}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${safeSheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('\n  ')}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1C1917"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    ...safeSheets.map((sheet, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: Buffer.from(buildWorksheetXml(sheet), 'utf8'),
    })),
  ];

  return buildZipBuffer(entries);
}

function formatIstDateTime(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export interface AdminRestaurantRatingRow {
  name: string;
  restaurantCode: string;
  ordersCount: number;
  revenue: number;
  averageRating: number | null;
  feedbackCount: number;
}

export function buildOrdersExcelBuffer(params: {
  reportTitle: string;
  period: AnalyticsPeriod;
  dateFilterLabel: string;
  orders: OrderWithDetails[];
  streaks?: CustomerStreak[];
  defaultRestaurantName?: string;
  defaultRestaurantCode?: string;
  restaurantRatingsSummary?: AdminRestaurantRatingRow[];
}): Buffer {
  const orderRows: CellValue[][] = params.orders.map((order) => {
    const restName = order.restaurant?.name ?? params.defaultRestaurantName ?? '';
    const restCode =
      order.restaurant?.restaurantCode ?? params.defaultRestaurantCode ?? '';
    const invoiceNo = getOrderInvoiceNumber(order, restName);
    const itemsText = order.items
      .map((it) => `${it.quantity}x ${it.name}`)
      .join(', ');
    return [
      invoiceNo,
      formatIstDateTime(order.paidAt ?? order.createdAt),
      restName,
      restCode,
      order.tableNumber,
      order.customerName,
      order.customerMobile,
      order.adultsCount,
      order.childrenCount,
      order.adultsCount + order.childrenCount,
      itemsText,
      order.paymentMethodDetail || order.paymentSource,
      order.paymentStatus,
      order.orderStatus,
      Number(order.totalAmount.toFixed(2)),
      order.feedbackRating != null ? `${order.feedbackRating} / 5` : 'Not Rated',
      order.feedbackComment ?? '',
    ];
  });

  // Aggregate deduplicated customer directory by mobile number
  const streakByMobile = new Map<string, CustomerStreak>();
  for (const s of params.streaks ?? []) {
    streakByMobile.set(s.customerMobile, s);
  }

  const customerMap = new Map<
    string,
    {
      name: string;
      mobile: string;
      ordersCount: number;
      adultsTotal: number;
      childrenTotal: number;
      totalSpent: number;
      lastOrderAt: Date;
      modes: Set<string>;
      ratingSum: number;
      ratingCount: number;
      latestComment: string;
    }
  >();

  let totalRatingSum = 0;
  let totalRatingCount = 0;

  for (const order of params.orders) {
    if (order.feedbackRating != null) {
      totalRatingSum += order.feedbackRating;
      totalRatingCount += 1;
    }
    if (order.orderStatus === 'CANCELLED') continue;
    const key = order.customerMobile.trim() || order.customerName;
    const existing = customerMap.get(key);
    const modeLabel = order.paymentMethodDetail || order.paymentSource;
    if (!existing) {
      customerMap.set(key, {
        name: order.customerName,
        mobile: order.customerMobile,
        ordersCount: 1,
        adultsTotal: order.adultsCount,
        childrenTotal: order.childrenCount,
        totalSpent: order.totalAmount,
        lastOrderAt: order.createdAt,
        modes: new Set([modeLabel]),
        ratingSum: order.feedbackRating ?? 0,
        ratingCount: order.feedbackRating != null ? 1 : 0,
        latestComment: order.feedbackComment ?? '',
      });
    } else {
      existing.ordersCount += 1;
      existing.adultsTotal += order.adultsCount;
      existing.childrenTotal += order.childrenCount;
      existing.totalSpent += order.totalAmount;
      if (order.feedbackRating != null) {
        existing.ratingSum += order.feedbackRating;
        existing.ratingCount += 1;
      }
      if (order.feedbackComment) {
        existing.latestComment = order.feedbackComment;
      }
      if (order.createdAt > existing.lastOrderAt) {
        existing.lastOrderAt = order.createdAt;
        existing.name = order.customerName;
      }
      existing.modes.add(modeLabel);
    }
  }

  const customerRows: CellValue[][] = Array.from(customerMap.values())
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .map((c) => {
      const streak = streakByMobile.get(c.mobile);
      const avgCustRating =
        c.ratingCount > 0
          ? `${(c.ratingSum / c.ratingCount).toFixed(1)} / 5`
          : 'Not Rated';
      return [
        c.name,
        c.mobile,
        c.ordersCount,
        c.adultsTotal,
        c.childrenTotal,
        Number(c.totalSpent.toFixed(2)),
        formatIstDateTime(c.lastOrderAt),
        Array.from(c.modes).join(', '),
        streak ? streak.currentStreak : '',
        streak ? streak.totalVisits : c.ordersCount,
        avgCustRating,
        c.latestComment,
      ];
    });

  const summary = buildAnalyticsSummary(params.orders, params.period);
  const cancelledCount = params.orders.filter(
    (o) => o.orderStatus === 'CANCELLED',
  ).length;
  const overallAvgRating =
    totalRatingCount > 0
      ? `${(totalRatingSum / totalRatingCount).toFixed(2)} / 5`
      : 'No ratings yet';

  const summaryRows: CellValue[][] = [
    ['Report', params.reportTitle],
    ['Period Basis', params.period.toUpperCase()],
    ['Date / Range Filter', params.dateFilterLabel || 'Current Period'],
    ['Total Active Orders', summary.totalOrders],
    ['Cancelled Orders', cancelledCount],
    ['Total Revenue', Number(summary.totalRevenue.toFixed(2))],
    ['Cash Revenue', Number(summary.cashRevenue.toFixed(2))],
    ['Online / QR Revenue', Number(summary.onlineRevenue.toFixed(2))],
    ['Average Order Value', Number(summary.averageOrderValue.toFixed(2))],
    ['Cash Orders', summary.cashOrders],
    ['Online / QR Orders', summary.onlineOrders],
    ['Total Adults Served', summary.totalAdults],
    ['Total Children Served', summary.totalChildren],
    ['Unique Customers', customerRows.length],
    ['Average Restaurant Rating', overallAvgRating],
    ['Total Feedback Responses', totalRatingCount],
    ['Generated At (IST)', formatIstDateTime(new Date())],
  ];

  const sheets: XlsxSheet[] = [
    {
      name: 'Customer Orders',
      headers: [
        'Invoice No.',
        'Order Date & Time',
        'Restaurant',
        'Restaurant ID',
        'Table #',
        'Customer Name',
        'Mobile Number',
        'Adults',
        'Children',
        'Total Guests',
        'Ordered Items',
        'Payment Mode',
        'Payment Status',
        'Order Status',
        'Total Amount',
        'Customer Rating (★)',
        'Feedback Comment',
      ],
      rows: orderRows,
    },
    {
      name: 'Customer Directory',
      headers: [
        'Customer Name',
        'Mobile Number',
        'Orders in Period',
        'Total Adults',
        'Total Children',
        'Total Spent',
        'Last Visit',
        'Payment Methods',
        'Current Streak',
        'Lifetime / Period Visits',
        'Avg Customer Rating (★)',
        'Latest Feedback',
      ],
      rows: customerRows,
    },
    {
      name: 'Summary',
      headers: ['Metric', 'Value'],
      rows: summaryRows,
      colWidths: [28, 40],
    },
  ];

  if (params.restaurantRatingsSummary && params.restaurantRatingsSummary.length > 0) {
    sheets.push({
      name: 'Restaurant Ratings',
      headers: [
        'Restaurant Name',
        'Restaurant ID',
        'Orders in Period',
        'Revenue in Period',
        'Average Rating (★)',
        'Feedback Responses',
      ],
      rows: params.restaurantRatingsSummary.map((r) => [
        r.name,
        r.restaurantCode,
        r.ordersCount,
        Number(r.revenue.toFixed(2)),
        r.averageRating != null ? `${r.averageRating.toFixed(2)} / 5` : 'No ratings yet',
        r.feedbackCount,
      ]),
    });
  }

  return buildXlsxWorkbook(sheets);
}
