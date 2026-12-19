import crypto from 'node:crypto';

export interface RazorpayOrderResult {
  mode: 'LIVE' | 'DEMO';
  keyId: string | null;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID?.trim() &&
      process.env.RAZORPAY_KEY_SECRET?.trim(),
  );
}

/**
 * Creates a Razorpay order via Razorpay's Orders API when keys are configured.
 * If keys are absent in local dev, returns a clearly labeled DEMO order payload
 * so UPI checkout can be tested end-to-end without live merchant credentials.
 */
export async function createRazorpayOrder(params: {
  amountRupees: number;
  receiptRef: string;
  razorpayAccountId?: string | null;
}): Promise<RazorpayOrderResult> {
  const amountPaise = Math.round(params.amountRupees * 100);
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    return {
      mode: 'DEMO',
      keyId: null,
      razorpayOrderId: `order_demo_${crypto.randomBytes(6).toString('hex')}`,
      amountPaise,
      currency: 'INR',
    };
  }

  const body: Record<string, unknown> = {
    amount: amountPaise,
    currency: 'INR',
    receipt: params.receiptRef.slice(0, 40),
  };

  // Optional Razorpay Route automatic transfer to the restaurant's linked bank/UPI account
  if (params.razorpayAccountId?.trim()) {
    body.transfers = [
      {
        account: params.razorpayAccountId.trim(),
        amount: amountPaise,
        currency: 'INR',
      },
    ];
  }

  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${authHeader}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Razorpay order creation failed: ${text}`);
  }

  const json = (await res.json()) as { id: string; amount: number; currency: string };
  return {
    mode: 'LIVE',
    keyId,
    razorpayOrderId: json.id,
    amountPaise: json.amount,
    currency: json.currency,
  };
}

export function verifyRazorpaySignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
    .digest('hex');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.razorpaySignature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
