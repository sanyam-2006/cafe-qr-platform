import crypto from 'node:crypto';
import { deriveInvoicePrefix } from '@cafe-qr/shared';

/**
 * Generates a 10-character alphanumeric Invoice No.:
 * 4 uppercase alphabets followed by 6 numerical digits (e.g. DEMO482910).
 */
export function generateInvoiceNumber(restaurantName?: string): string {
  const prefix = deriveInvoicePrefix(restaurantName);
  const digits = crypto.randomInt(100000, 1000000).toString();
  return `${prefix}${digits}`;
}
