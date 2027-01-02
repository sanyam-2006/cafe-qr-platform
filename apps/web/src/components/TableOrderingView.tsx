'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateDistanceMeters,
  formatCurrency,
  SOCKET_EVENTS,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type OrderDTO,
  type PaymentSource,
  type SessionClosedReason,
  type TableScanState,
} from '@cafe-qr/shared';
import {
  Check,
  CreditCard,
  Flame,
  Lock,
  MapPin,
  Minus,
  Plus,
  ReceiptText,
  ShoppingBag,
  Smartphone,
  Star,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  closeTableScanSession,
  createRazorpayUpiOrder,
  fetchOrderReceipt,
  getApiBaseUrl,
  getClosedTabStorageKey,
  getLastReceiptStorageKey,
  getScanStorageKey,
  getSessionCookieName,
  getSessionStorageKey,
  pingScanActivity,
  placeCustomerOrder,
  scanTableQr,
  type RazorpayInitResponse,
} from '@/lib/api';
import { LiveOrderTracker } from './LiveOrderTracker';
import { OrderReceiptModal } from './OrderReceiptModal';
import { PublicFeedbackList } from './PublicFeedbackList';
import { StreakLeaderboard } from './StreakLeaderboard';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function sanitizeGuestCountInput(raw: string): string {
  const digitsOnly = raw.replace(/[^0-9]/g, '');
  const trimmed = digitsOnly.replace(/^0+(?=\d)/, '');
  if (!trimmed) return '';
  const num = Number.parseInt(trimmed, 10);
  return num > 50 ? '50' : trimmed;
}

function downloadQrDataUrl(qrDataUrl: string, fileName = 'order-payment-qr.png') {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = qrDataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function detectMobileOs(): 'ios' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function buildPaymentAppDeepLink(
  upiUri: string | null | undefined,
  app: 'GPay' | 'PhonePe' | 'Paytm' | 'UPI',
  os: 'ios' | 'android' | 'other',
): string | null {
  const raw = upiUri?.trim() || '';
  const qIndex = raw.indexOf('?');
  const query = qIndex >= 0 ? raw.slice(qIndex + 1) : '';

  if (os === 'android') {
    if (!query) {
      if (app === 'GPay') return 'tez://upi/pay';
      if (app === 'PhonePe') return 'phonepe://pay';
      if (app === 'Paytm') return 'paytmmp://pay';
      return 'upi://pay';
    }
    if (app === 'GPay') {
      return `intent://pay?${query}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`;
    }
    if (app === 'PhonePe') {
      return `intent://pay?${query}#Intent;scheme=upi;package=com.phonepe.app;end`;
    }
    if (app === 'Paytm') {
      return `intent://pay?${query}#Intent;scheme=upi;package=net.one97.paytm;end`;
    }
    return `upi://pay?${query}`;
  }

  if (os === 'ios') {
    const suffix = query ? `?${query}` : '';
    if (app === 'PhonePe') return `phonepe://pay${suffix}`;
    if (app === 'Paytm') return `paytmmp://pay${suffix}`;
    return `tez://upi/pay${suffix}`;
  }

  return query ? `upi://pay?${query}` : null;
}

function launchPaymentAppDirectly(params: {
  upiUri?: string | null;
  qrDataUrl: string;
  upiApp: 'GPay' | 'PhonePe' | 'Paytm' | 'UPI';
}): 'launched' | 'chooser' | 'downloaded' {
  const os = detectMobileOs();

  // When generic `UPI` is selected, launch `upi://pay?...&am=...` directly so Android opens the
  // device payment-app chooser popup with the exact order total already filled.
  if (params.upiApp === 'UPI') {
    const uriToLaunch = params.upiUri?.trim() || 'upi://pay';
    if (typeof window !== 'undefined' && os !== 'other') {
      window.location.href = uriToLaunch;
      return 'chooser';
    }
    downloadQrDataUrl(params.qrDataUrl);
    return 'downloaded';
  }

  const deepLink = buildPaymentAppDeepLink(params.upiUri, params.upiApp, os);
  if (!params.upiUri) {
    downloadQrDataUrl(params.qrDataUrl);
  }

  if (deepLink && typeof window !== 'undefined') {
    window.location.href = deepLink;
    return 'launched';
  }

  downloadQrDataUrl(params.qrDataUrl);
  return 'downloaded';
}

interface TableOrderingViewProps {
  slug: string;
  tableNumber: number;
  initialScanState?: TableScanState | null;
  adminPreview?: boolean;
}

export function TableOrderingView({
  slug,
  tableNumber,
  initialScanState = null,
  adminPreview = false,
}: TableOrderingViewProps) {
  const [scanState, setScanState] = useState<TableScanState | null>(
    initialScanState,
  );
  const [loading, setLoading] = useState(!initialScanState);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'streaks' | 'feedback'>('menu');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Guest checkout fields (no customer login required)
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [adultsInput, setAdultsInput] = useState('0');
  const [childrenInput, setChildrenInput] = useState('0');
  const [paymentSource, setPaymentSource] = useState<PaymentSource>('CASH');
  const [upiApp, setUpiApp] = useState<'GPay' | 'PhonePe' | 'Paytm' | 'UPI'>('GPay');
  const [upiSheetError, setUpiSheetError] = useState<string | null>(null);
  const [qrActionTip, setQrActionTip] = useState<string | null>(null);
  const [razorpaySheet, setRazorpaySheet] = useState<{
    rzp: RazorpayInitResponse;
    items: Array<{ menuItemId: string; quantity: number }>;
  } | null>(null);
  const [receiptData, setReceiptData] = useState<{
    restaurant: TableScanState['restaurant'];
    order: OrderDTO;
  } | null>(null);
  const [hasSavedReceipt, setHasSavedReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [scanSecondsLeft, setScanSecondsLeft] = useState<number | null>(null);
  const wasInsideGeofenceRef = useRef(false);
  const scanStateRef = useRef<TableScanState | null>(initialScanState ?? null);

  useEffect(() => {
    scanStateRef.current = scanState;
  }, [scanState]);

  // 30m geofence location check state (active only when restaurant lat/lng is pinned)
  const [geoStatus, setGeoStatus] = useState<
    'idle' | 'checking' | 'ok' | 'denied' | 'out_of_range'
  >('idle');
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [geoDistanceMeters, setGeoDistanceMeters] = useState<number | null>(null);
  const [geoErrorMsg, setGeoErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setHasSavedReceipt(
      Boolean(window.localStorage.getItem(getLastReceiptStorageKey(slug, tableNumber))),
    );
  }, [slug, tableNumber, scanState]);

  const loadState = useCallback(
    async (attempt = 0) => {
      try {
        setError(null);
        const storageKey = getSessionStorageKey(slug, tableNumber);
        const scanKey = getScanStorageKey(slug, tableNumber);
        const closedKey = getClosedTabStorageKey(slug, tableNumber);
        const cookieName = getSessionCookieName(slug, tableNumber);

        if (!adminPreview && typeof window !== 'undefined') {
          try {
            const rawClosed = window.sessionStorage.getItem(closedKey);
            if (rawClosed) {
              const parsed = JSON.parse(rawClosed) as {
                reason?: SessionClosedReason;
                message?: string;
                restaurant?: TableScanState['restaurant'];
              };
              const fallbackRest = parsed.restaurant ?? scanStateRef.current?.restaurant;
              if (fallbackRest) {
                setScanState({
                  state: 'CLOSED',
                  restaurant: fallbackRest,
                  reason: parsed.reason ?? 'FEEDBACK_SUBMITTED',
                  message:
                    parsed.message ||
                    'Your session has closed. You may close this tab now.',
                });
                setLoading(false);
                try {
                  window.close();
                } catch {
                  // browser may block script close
                }
                return;
              }
            }
          } catch {
            // ignore storage parse failure
          }
        }

        const savedSession =
          typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
        let savedScanToken: string | null = null;
        if (typeof window !== 'undefined') {
          try {
            const rawScan = window.sessionStorage.getItem(scanKey);
            if (rawScan) {
              const parsed = JSON.parse(rawScan) as { scanToken?: string };
              savedScanToken = parsed.scanToken ?? null;
            }
          } catch {
            savedScanToken = null;
          }
        }
        const result = await scanTableQr(
          slug,
          tableNumber,
          adminPreview ? null : savedSession,
          12000,
          adminPreview ? null : savedScanToken,
          adminPreview,
        );
        if (result.state === 'AVAILABLE' && !adminPreview && typeof window !== 'undefined') {
          if (savedSession) {
            window.localStorage.removeItem(storageKey);
            document.cookie = `${cookieName}=; path=/; max-age=0`;
          }
          window.sessionStorage.setItem(
            scanKey,
            JSON.stringify({
              scanToken: result.scanToken,
              scanExpiresAt: result.scanExpiresAt,
              closed: false,
            }),
          );
        }
        if (result.state === 'CLOSED' && !adminPreview && typeof window !== 'undefined') {
          window.localStorage.removeItem(storageKey);
          document.cookie = `${cookieName}=; path=/; max-age=0`;
          try {
            window.sessionStorage.setItem(
              closedKey,
              JSON.stringify({
                reason: result.reason,
                message: result.message,
                restaurant: result.restaurant,
              }),
            );
          } catch {
            // ignore storage error
          }
        }
        setScanState(result);
        setLoading(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load menu';
        const isTransient =
          attempt < 4 &&
          (msg.includes('Failed to fetch') ||
            msg.includes('aborted') ||
            msg.includes('502') ||
            msg.includes('503') ||
            msg.includes('NetworkError'));
        if (isTransient) {
          setTimeout(() => {
            void loadState(attempt + 1);
          }, 2500);
          return;
        }
        setError(msg);
        setLoading(false);
      }
    },
    [slug, tableNumber],
  );

  // Enforce 5-minute scan countdown ONLY until the customer adds at least 1 item to the cart.
  // Once any item is added to cart (hasCartActivity = true), permanently remove the scan timer.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      adminPreview ||
      !scanState ||
      scanState.state !== 'AVAILABLE' ||
      scanState.hasCartActivity
    ) {
      setScanSecondsLeft(null);
      return;
    }

    const scanKey = getScanStorageKey(slug, tableNumber);
    const expiresAtMs = new Date(scanState.scanExpiresAt).getTime();

    const checkRemaining = () => {
      const rem = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setScanSecondsLeft(rem);
      if (rem <= 0) {
        const expiredMsg =
          'Your QR session closed after 5 minutes without adding any item to your cart. Please scan the table QR code at the café again.';
        try {
          window.sessionStorage.setItem(
            scanKey,
            JSON.stringify({
              scanToken: scanState.scanToken,
              scanExpiresAt: scanState.scanExpiresAt,
              hasCartActivity: false,
              closed: true,
            }),
          );
          window.sessionStorage.setItem(
            getClosedTabStorageKey(slug, tableNumber),
            JSON.stringify({
              reason: 'SCAN_EXPIRED',
              message: expiredMsg,
              restaurant: scanState.restaurant,
            }),
          );
        } catch {
          // ignore storage error
        }
        void closeTableScanSession(slug, tableNumber, scanState.scanToken);
        setCheckoutOpen(false);
        setRazorpaySheet(null);
        setCart({});
        setScanState({
          state: 'CLOSED',
          restaurant: scanState.restaurant,
          reason: 'SCAN_EXPIRED',
          message: expiredMsg,
        });
        try {
          window.close();
        } catch {
          // window.close may be blocked by mobile browsers
        }
        return true;
      }
      return false;
    };

    if (checkRemaining()) return;
    const id = setInterval(() => {
      if (checkRemaining()) {
        clearInterval(id);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [adminPreview, scanState, slug, tableNumber]);

  const restLat = scanState?.restaurant.latitude ?? null;
  const restLng = scanState?.restaurant.longitude ?? null;
  const restRadius = scanState?.restaurant.geofenceRadiusMeters ?? 30;
  const restNameForGeo = scanState?.restaurant.name ?? 'the café';

  const closeForGeofenceExit = useCallback(
    (distMeters: number) => {
      if (!scanState || scanState.state === 'CLOSED' || scanState.state === 'PAUSED') {
        return;
      }
      const geoMsg = `Thank you for visiting ${restNameForGeo}! You moved outside the ${restRadius}m café protection radius (${Math.round(distMeters)}m away), so this session closed safely. Visit again...`;
      if (typeof window !== 'undefined') {
        try {
          if (scanState.state === 'AVAILABLE') {
            window.sessionStorage.setItem(
              getScanStorageKey(slug, tableNumber),
              JSON.stringify({
                scanToken: scanState.scanToken,
                scanExpiresAt: scanState.scanExpiresAt,
                closed: true,
              }),
            );
          }
          window.sessionStorage.setItem(
            getClosedTabStorageKey(slug, tableNumber),
            JSON.stringify({
              reason: 'GEOFENCE_EXIT',
              message: geoMsg,
              restaurant: scanState.restaurant,
            }),
          );
        } catch {
          // ignore storage error
        }
      }
      if (scanState.state === 'AVAILABLE') {
        void closeTableScanSession(slug, tableNumber, scanState.scanToken);
      }
      setCheckoutOpen(false);
      setRazorpaySheet(null);
      setCart({});
      setGeoStatus('out_of_range');
      setGeoDistanceMeters(Math.round(distMeters));
      setScanState({
        state: 'CLOSED',
        restaurant: scanState.restaurant,
        reason: 'GEOFENCE_EXIT',
        message: geoMsg,
      });
      try {
        window.close();
      } catch {
        // window.close may be blocked by mobile browsers
      }
    },
    [restNameForGeo, restRadius, scanState, slug, tableNumber],
  );

  const verifyGeofence = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (restLat == null || restLng == null) {
      setGeoStatus('ok');
      return;
    }
    if (!navigator.geolocation) {
      setGeoStatus('denied');
      setGeoErrorMsg(
        `GPS location is unavailable on this browser. Ordering requires verifying you are within ${restRadius}m of ${restNameForGeo}.`,
      );
      return;
    }

    setGeoStatus('checking');
    setGeoErrorMsg(null);
    const applyPos = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      setGeoCoords({ lat, lng });
      const dist = calculateDistanceMeters(restLat, restLng, lat, lng);
      setGeoDistanceMeters(Math.round(dist));
      if (dist > restRadius) {
        if (wasInsideGeofenceRef.current) {
          closeForGeofenceExit(dist);
        } else {
          setGeoStatus('out_of_range');
          setGeoErrorMsg(
            `You are ${Math.round(dist)}m away from ${restNameForGeo}. Customer ordering only works within ${restRadius}m of the restaurant.`,
          );
        }
      } else {
        wasInsideGeofenceRef.current = true;
        setGeoStatus('ok');
      }
    };
    const applyError = () => {
      setGeoStatus('denied');
      setGeoErrorMsg(
        `Please allow Location permission so we can verify you are inside ${restNameForGeo} (within ${restRadius}m).`,
      );
    };

    navigator.geolocation.getCurrentPosition(
      applyPos,
      (err) => {
        if (err.code === 1) {
          applyError();
          return;
        }
        navigator.geolocation.getCurrentPosition(applyPos, applyError, {
          enableHighAccuracy: false,
          timeout: 15000,
          maximumAge: 30000,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );
  }, [closeForGeofenceExit, restLat, restLng, restRadius, restNameForGeo]);

  useEffect(() => {
    if (adminPreview || !scanState || scanState.state !== 'AVAILABLE') return;
    verifyGeofence();
  }, [adminPreview, scanState?.state, verifyGeofence]);

  // Continuous live GPS geofence monitor: if customer leaves the protection radius while browsing/ordering,
  // auto-close the site with a Thank You page.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      adminPreview ||
      !scanState ||
      (scanState.state !== 'AVAILABLE' && scanState.state !== 'ACTIVE_SESSION') ||
      restLat == null ||
      restLng == null ||
      !navigator.geolocation
    ) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGeoCoords({ lat, lng });
        const dist = calculateDistanceMeters(restLat, restLng, lat, lng);
        setGeoDistanceMeters(Math.round(dist));
        if (dist <= restRadius) {
          wasInsideGeofenceRef.current = true;
          setGeoStatus('ok');
          setGeoErrorMsg(null);
        } else if (wasInsideGeofenceRef.current) {
          closeForGeofenceExit(dist);
        } else {
          setGeoStatus('out_of_range');
          setGeoErrorMsg(
            `You are ${Math.round(dist)}m away from ${restNameForGeo}. Customer ordering only works within ${restRadius}m of the restaurant.`,
          );
        }
      },
      () => {
        // Ignore transient watch timeouts; initial check / manual retry handles denied permissions
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    adminPreview,
    closeForGeofenceExit,
    restLat,
    restLng,
    restNameForGeo,
    restRadius,
    scanState?.state,
  ]);

  // When a customer switches to GPay/PhonePe on iOS/Android and returns, or waits for owner QR confirmation,
  // refresh state on focus/visibility and poll gently so they never stay stuck if OS paused WebSockets.
  const awaitingOwnerPayment =
    scanState?.state === 'ACTIVE_SESSION' &&
    scanState.order.paymentSource === 'ONLINE' &&
    scanState.order.paymentStatus === 'PENDING';

  useEffect(() => {
    if (typeof window === 'undefined' || !awaitingOwnerPayment) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadState();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const intervalId = setInterval(() => {
      void loadState();
    }, 5000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(intervalId);
    };
  }, [awaitingOwnerPayment, loadState]);

  useEffect(() => {
    // On refresh inside an already-closed browser tab, stay strictly CLOSED instead of re-opening Menu.
    if (!adminPreview && typeof window !== 'undefined') {
      try {
        const closedRaw = window.sessionStorage.getItem(
          getClosedTabStorageKey(slug, tableNumber),
        );
        if (closedRaw) {
          void loadState();
          return;
        }
      } catch {
        // ignore storage error
      }
    }

    // Only fetch on mount if SSR didn't already supply data (or if localStorage/sessionStorage has an existing token SSR didn't see)
    if (!initialScanState) {
      void loadState();
      return;
    }
    if (adminPreview) return;
    if (typeof window !== 'undefined') {
      if (initialScanState.state === 'CLOSED') {
        try {
          window.sessionStorage.setItem(
            getClosedTabStorageKey(slug, tableNumber),
            JSON.stringify({
              reason: initialScanState.reason,
              message: initialScanState.message,
              restaurant: initialScanState.restaurant,
            }),
          );
        } catch {
          // ignore storage error
        }
        return;
      }
      if (initialScanState.state === 'AVAILABLE') {
        const scanKey = getScanStorageKey(slug, tableNumber);
        const existingRaw = window.sessionStorage.getItem(scanKey);
        if (existingRaw) {
          void loadState();
          return;
        }
        window.sessionStorage.setItem(
          scanKey,
          JSON.stringify({
            scanToken: initialScanState.scanToken,
            scanExpiresAt: initialScanState.scanExpiresAt,
            closed: false,
          }),
        );
      }
      if (initialScanState.state === 'RESERVED') {
        const saved = window.localStorage.getItem(
          getSessionStorageKey(slug, tableNumber),
        );
        if (saved) void loadState();
      }
    }
  }, [initialScanState, loadState, slug, tableNumber]);

  // Real-time Socket.IO connection for live ETA & table release updates
  const restaurantId = scanState?.restaurant.id;
  useEffect(() => {
    if (!restaurantId) return;
    const socket = io(getApiBaseUrl(), { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.JOIN_TABLE, { restaurantId, tableNumber });
      socket.emit(SOCKET_EVENTS.JOIN_RESTAURANT, restaurantId);
    });

    socket.on(SOCKET_EVENTS.ORDER_UPDATED, (updatedOrder: OrderDTO) => {
      setScanState((prev) => {
        if (!prev || prev.state !== 'ACTIVE_SESSION') return prev;
        if (prev.order.id !== updatedOrder.id) return prev;
        return { ...prev, order: updatedOrder };
      });
    });

    socket.on(SOCKET_EVENTS.TABLE_UPDATED, (updatedTable: DiningTableDTO) => {
      if (updatedTable.tableNumber !== tableNumber) return;
      if (updatedTable.status === 'AVAILABLE') {
        const current = scanStateRef.current;
        if (current?.state === 'ACTIVE_SESSION' && !current.order.feedbackClosedAt) {
          // Keep the customer in ACTIVE_SESSION so they can view receipt & submit 5-star feedback
          // even after the owner frees the table.
          return;
        }
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(getSessionStorageKey(slug, tableNumber));
          document.cookie = `${getSessionCookieName(slug, tableNumber)}=; path=/; max-age=0`;
        }
        setCart({});
        setCheckoutOpen(false);
        void loadState();
      }
    });

    socket.on(SOCKET_EVENTS.MENU_UPDATED, () => {
      void loadState();
    });

    socket.on(SOCKET_EVENTS.RESTAURANT_STATUS_UPDATED, () => {
      void loadState();
    });

    socket.on(SOCKET_EVENTS.STREAK_UPDATED, (streaks: CustomerStreakDTO[]) => {
      setScanState((prev) => {
        if (
          !prev ||
          prev.state === 'RESERVED' ||
          prev.state === 'PAUSED' ||
          prev.state === 'CLOSED'
        ) {
          return prev;
        }
        return { ...prev, streaks };
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [restaurantId, slug, tableNumber, loadState]);

  const availableItems = useMemo(
    () => (scanState?.state === 'AVAILABLE' ? scanState.items : []),
    [scanState],
  );

  const cartSummary = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const item of availableItems) {
      const qty = cart[item.id] ?? 0;
      if (qty > 0) {
        count += qty;
        total += qty * item.price;
      }
    }
    return { count, total };
  }, [availableItems, cart]);

  // Permanently unlock & remove the 5-minute idle timer as soon as customer adds any item to cart
  useEffect(() => {
    if (
      adminPreview ||
      !scanState ||
      scanState.state !== 'AVAILABLE' ||
      scanState.hasCartActivity ||
      cartSummary.count <= 0
    ) {
      return;
    }

    const tokenForUnlock = scanState.scanToken;
    setScanState((prev) =>
      prev && prev.state === 'AVAILABLE' && prev.scanToken === tokenForUnlock
        ? { ...prev, hasCartActivity: true }
        : prev,
    );
    void pingScanActivity(slug, tableNumber, tokenForUnlock, true).then((res) => {
      if (!res?.scanExpiresAt || typeof window === 'undefined') return;
      try {
        window.sessionStorage.setItem(
          getScanStorageKey(slug, tableNumber),
          JSON.stringify({
            scanToken: tokenForUnlock,
            scanExpiresAt: res.scanExpiresAt,
            hasCartActivity: true,
            closed: false,
          }),
        );
      } catch {
        // ignore storage failure
      }
    });
  }, [adminPreview, cartSummary.count, scanState, slug, tableNumber]);

  function updateQty(itemId: string, delta: number) {
    setCart((prev) => {
      const next = (prev[itemId] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  }

  async function finalizeOrder(params: {
    items: Array<{ menuItemId: string; quantity: number }>;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) {
    const activeScanToken =
      scanState?.state === 'AVAILABLE' ? scanState.scanToken : undefined;
    const adultsCount = Math.min(50, Math.max(0, Number.parseInt(adultsInput || '0', 10) || 0));
    const childrenCount = Math.min(50, Math.max(0, Number.parseInt(childrenInput || '0', 10) || 0));
    const result = await placeCustomerOrder(
      slug,
      tableNumber,
      {
        customerName: customerName.trim(),
        customerMobile: customerMobile.trim(),
        adultsCount,
        childrenCount,
        paymentSource,
        upiApp: paymentSource === 'ONLINE' ? upiApp : undefined,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature,
        items: params.items,
      },
      activeScanToken,
      geoCoords,
    );

    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(getScanStorageKey(slug, tableNumber));
      window.localStorage.setItem(
        getSessionStorageKey(slug, tableNumber),
        result.sessionToken,
      );
      document.cookie = `${getSessionCookieName(slug, tableNumber)}=${encodeURIComponent(result.sessionToken)}; path=/; max-age=86400; SameSite=Lax`;
      window.localStorage.setItem(
        getLastReceiptStorageKey(slug, tableNumber),
        JSON.stringify({
          orderId: result.order.id,
          sessionToken: result.sessionToken,
        }),
      );
      setHasSavedReceipt(true);
    }

    setRazorpaySheet(null);
    setCheckoutOpen(false);
    setCart({});
    if (
      (result.order.paymentStatus === 'PAID' ||
        result.order.paymentSource === 'CASH') &&
      scanState
    ) {
      setReceiptData({ restaurant: scanState.restaurant, order: result.order });
    }
    await loadState();
  }

  async function handleOpenSavedReceipt() {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(
      getLastReceiptStorageKey(slug, tableNumber),
    );
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { orderId: string; sessionToken: string };
      const data = await fetchOrderReceipt(slug, parsed.orderId, parsed.sessionToken);
      setReceiptData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt unavailable');
    }
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!scanState || scanState.state !== 'AVAILABLE') return;
    setSubmitError(null);

    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

    if (items.length === 0) {
      setSubmitError('Please add at least one item to your order.');
      return;
    }

    const parsedAdults = Number.parseInt(adultsInput || '0', 10) || 0;
    const parsedChildren = Number.parseInt(childrenInput || '0', 10) || 0;
    if (parsedAdults + parsedChildren < 1) {
      setSubmitError('Please enter at least 1 guest (Adults or Children).');
      return;
    }

    try {
      setSubmitting(true);
      if (paymentSource === 'CASH') {
        setRazorpaySheet(null);
        await finalizeOrder({ items });
        return;
      }

      // Online payment -> initiate Razorpay UPI order
      const rzp = await createRazorpayUpiOrder(
        slug,
        tableNumber,
        items,
        scanState.scanToken,
        geoCoords,
      );
      if (rzp.mode === 'LIVE' && rzp.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Could not load Razorpay Checkout script');
        }

        const rzpInstance = new window.Razorpay({
          key: rzp.keyId,
          amount: rzp.amountPaise,
          currency: rzp.currency,
          name: rzp.restaurantName,
          description: `Table #${tableNumber} • ${upiApp}`,
          order_id: rzp.razorpayOrderId,
          prefill: {
            name: customerName.trim(),
            contact: customerMobile.trim(),
          },
          config: {
            display: {
              blocks: {
                upi: {
                  name: 'Pay via UPI',
                  instruments: [{ method: 'upi' }],
                },
              },
              sequence: ['block.upi'],
              preferences: { show_default_blocks: true },
            },
          },
          handler: (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            void finalizeOrder({
              items,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
          },
        });
        rzpInstance.open();
        return;
      }

      // Show Owner Payment QR directly (and trigger device UPI app chooser popup if 'UPI' selected on mobile)
      setUpiSheetError(null);
      setQrActionTip(null);
      setRazorpaySheet({ rzp, items });
      if (
        upiApp === 'UPI' &&
        rzp.upiQrDataUrl &&
        detectMobileOs() !== 'other'
      ) {
        const outcome = launchPaymentAppDirectly({
          upiUri: rzp.upiUri,
          qrDataUrl: rzp.upiQrDataUrl,
          upiApp: 'UPI',
        });
        if (outcome === 'chooser') {
          setQrActionTip(
            'Choose any payment app from your device popup, complete payment, then tap "I Have Paid — Notify Owner".',
          );
        }
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to place order');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-8 text-center shadow-sm">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-stone-200 border-t-amber-600" />
          <p className="mt-3 text-sm font-medium text-stone-600">
            Loading Table #{tableNumber} menu...
          </p>
        </div>
      </main>
    );
  }

  if (error || !scanState) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="w-full rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-red-700">Unable to Open QR Page</h1>
          <p className="mt-2 text-sm text-stone-600">{error || 'Not found'}</p>
          <button
            onClick={() => void loadState()}
            className="mt-4 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Try Again
          </button>
        </div>
      </main>
    );
  }

  const { restaurant } = scanState;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 pb-28 pt-5">
      {/* Branded Fresh Website Header */}
      <header
        className="mb-5 rounded-3xl p-6 text-white shadow-lg"
        style={{
          background: `linear-gradient(135deg, ${restaurant.primaryColor}, ${restaurant.accentColor})`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl bg-white/20 text-lg font-black tracking-tight backdrop-blur">
              {restaurant.logoImageUrl ? (
                <img
                  src={restaurant.logoImageUrl}
                  alt={restaurant.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                restaurant.logoText
              )}
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight">
                {restaurant.name}
              </h1>
              <p className="text-xs text-white/85">{restaurant.tagline}</p>
            </div>
          </div>
          <span className="rounded-full bg-black/25 px-3 py-1.5 text-xs font-bold backdrop-blur">
            {adminPreview ? 'Admin Preview' : `Table #${tableNumber}`}
          </span>
        </div>
        {restaurant.address && (
          <p className="mt-3 text-xs text-white/80">{restaurant.address}</p>
        )}
      </header>

      {/* State 0: PAUSED by platform admin */}
      {scanState.state === 'PAUSED' && (
        <section className="rounded-3xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-700">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-stone-900">
            Ordering System Temporarily Paused
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
            {scanState.message}
          </p>
        </section>
      )}

      {/* State 1: RESERVED for any other device */}
      {scanState.state === 'RESERVED' && (
        <section className="rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-stone-900">
            Table #{tableNumber} is Currently Reserved
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
            {scanState.message}
          </p>
          <p className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
            Already dining at this table? Re-open this QR code from the original phone
            used to place the order to see your live status.
          </p>
        </section>
      )}

      {/* State 2: ACTIVE_SESSION restored on the same customer device */}
      {scanState.state === 'ACTIVE_SESSION' && (
        <LiveOrderTracker
          slug={slug}
          restaurant={restaurant}
          order={scanState.order}
          streaks={scanState.streaks}
          feedbacks={scanState.feedbacks ?? []}
          sessionToken={
            typeof window !== 'undefined'
              ? window.localStorage.getItem(getSessionStorageKey(slug, tableNumber)) || ''
              : ''
          }
          onSessionClosed={(reason, message) => {
            if (typeof window !== 'undefined') {
              window.localStorage.removeItem(getSessionStorageKey(slug, tableNumber));
              window.sessionStorage.removeItem(getScanStorageKey(slug, tableNumber));
              document.cookie = `${getSessionCookieName(slug, tableNumber)}=; path=/; max-age=0`;
              try {
                window.sessionStorage.setItem(
                  getClosedTabStorageKey(slug, tableNumber),
                  JSON.stringify({ reason, message, restaurant }),
                );
              } catch {
                // ignore storage error
              }
            }
            setReceiptData(null);
            setScanState({
              state: 'CLOSED',
              restaurant,
              reason,
              message,
            });
            try {
              window.close();
            } catch {
              // ignore if browser blocks programmatic tab close
            }
          }}
        />
      )}

      {/* State 4: CLOSED session (5-min empty-cart timeout, geofence exit, 1-min feedback idle, or feedback submitted) */}
      {scanState.state === 'CLOSED' && (
        <section className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-700">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-stone-900">
            {scanState.reason === 'FEEDBACK_SUBMITTED' ||
            scanState.reason === 'GEOFENCE_EXIT'
              ? `Thank You for Visiting ${restaurant.name}!`
              : 'Session Closed Automatically'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
            {scanState.message}
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                window.close();
              } catch {
                // fallback message already shown
              }
            }}
            className="mt-5 rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-extrabold text-white"
          >
            Close Tab
          </button>
          <p className="mt-3 text-[11px] text-stone-400">
            If your browser keeps this tab open, you may safely close it now. To order
            again, scan the Table #{tableNumber} QR code at the café.
          </p>
        </section>
      )}

      {/* State 3: AVAILABLE fresh menu & ordering (gated by 30m geofence for customers if pinned; view-only in adminPreview) */}
      {scanState.state === 'AVAILABLE' &&
        (!adminPreview && restLat != null && restLng != null && geoStatus !== 'ok' ? (
          <section className="rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
              <MapPin className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-xl font-extrabold text-stone-900">
              {geoStatus === 'checking' || geoStatus === 'idle'
                ? `Verifying Location Inside ${restaurant.name}...`
                : geoStatus === 'out_of_range'
                  ? `Outside ${restRadius}m Café Radius`
                  : 'Location Access Required'}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
              {geoErrorMsg ||
                `For table ordering security, we verify that you are within ${restRadius} meters of ${restaurant.name}.`}
            </p>
            {geoDistanceMeters != null && geoStatus === 'out_of_range' && (
              <p className="mt-2 inline-block rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
                Current distance: {geoDistanceMeters}m (Max allowed: {restRadius}m)
              </p>
            )}
            <div className="mt-5">
              <button
                type="button"
                onClick={verifyGeofence}
                className="rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-extrabold text-white"
              >
                {geoStatus === 'checking' ? 'Checking GPS...' : 'Retry Location Check'}
              </button>
            </div>
          </section>
        ) : (
          <>
            {adminPreview ? (
              <div className="mb-3 flex items-center justify-between rounded-2xl border border-stone-300 bg-stone-100 px-4 py-2 text-xs font-bold text-stone-800">
                <span>Admin Menu Preview (View Only)</span>
                <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                  Cart Disabled
                </span>
              </div>
            ) : (
              scanSecondsLeft !== null && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900">
                  <span>
                    Table #{tableNumber} Active Scan (5m limit — add any item to keep open)
                  </span>
                  <span className="shrink-0 font-mono font-extrabold">
                    Closes in {Math.floor(scanSecondsLeft / 60)}:
                    {String(scanSecondsLeft % 60).padStart(2, '0')}
                  </span>
                </div>
              )
            )}

          {!adminPreview && hasSavedReceipt && (
            <button
              onClick={() => void handleOpenSavedReceipt()}
              className="mb-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-extrabold text-emerald-800 shadow-sm transition hover:bg-emerald-100"
            >
              <ReceiptText className="h-4 w-4" />
              View Last Paid Order Receipt
            </button>
          )}

          {/* Section Switcher: Menu vs Top Regular Customer Streak vs Feedback */}
          <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-stone-200/70 p-1">
            <button
              onClick={() => setActiveTab('menu')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === 'menu'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              <UtensilsCrossed className="h-4 w-4 shrink-0" />
              Fresh Menu
            </button>
            <button
              onClick={() => setActiveTab('streaks')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === 'streaks'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              <Flame className="h-4 w-4 shrink-0 text-amber-600" />
              Top Streaks
            </button>
            <button
              onClick={() => setActiveTab('feedback')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === 'feedback'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              <Star className="h-4 w-4 shrink-0 text-amber-500" />
              Feedback{(scanState.feedbacks?.length ?? 0) > 0 ? ` (${scanState.feedbacks!.length})` : ''}
            </button>
          </div>

          {activeTab === 'streaks' ? (
            <StreakLeaderboard
              streaks={scanState.streaks}
              accentColor={restaurant.accentColor}
            />
          ) : activeTab === 'feedback' ? (
            <PublicFeedbackList
              feedbacks={scanState.feedbacks ?? []}
              accentColor={restaurant.accentColor}
            />
          ) : (
            <div className="space-y-4">
              {/* Category Pills */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-stone-900 text-white'
                      : 'border border-stone-200 bg-white text-stone-600'
                  }`}
                >
                  All Items ({scanState.items.length})
                </button>
                {scanState.categories.map((cat) => {
                  const catCount = scanState.items.filter(
                    (item) => item.categoryId === cat.id,
                  ).length;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        selectedCategory === cat.id
                          ? 'bg-stone-900 text-white'
                          : 'border border-stone-200 bg-white text-stone-600'
                      }`}
                    >
                      {cat.name} ({catCount})
                    </button>
                  );
                })}
              </div>

              {/* Menu Items List */}
              <div className="space-y-3">
                {(() => {
                  const filtered = scanState.items.filter(
                    (item) =>
                      selectedCategory === 'ALL' ||
                      item.categoryId === selectedCategory,
                  );
                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-xs font-semibold text-stone-500">
                        No items in this category yet.
                      </div>
                    );
                  }
                  return filtered.map((item) => {
                    const qty = cart[item.id] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm ${
                          item.inStock
                            ? 'border-stone-200'
                            : 'border-stone-200/70 opacity-60'
                        }`}
                      >
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-16 w-16 shrink-0 rounded-xl border border-stone-200 object-cover"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-3 w-3 rounded-sm border ${
                                item.isVeg
                                  ? 'border-emerald-600 bg-emerald-500'
                                  : 'border-red-600 bg-red-500'
                              }`}
                            />
                            <h3 className="truncate text-base font-bold text-stone-900">
                              {item.name}
                            </h3>
                          </div>
                          {item.description && (
                            <p className="mt-1 text-xs text-stone-500">
                              {item.description}
                            </p>
                          )}
                          <p className="mt-2 text-sm font-extrabold text-stone-900">
                            {formatCurrency(item.price, restaurant.currencySymbol)}
                          </p>
                        </div>

                        <div>
                          {!item.inStock ? (
                            <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-500">
                              Out of stock
                            </span>
                          ) : adminPreview ? (
                            <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                              Available
                            </span>
                          ) : qty === 0 ? (
                            <button
                              onClick={() => updateQty(item.id, 1)}
                              className="rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90"
                              style={{ backgroundColor: restaurant.primaryColor }}
                            >
                              + Add
                            </button>
                          ) : (
                            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-2 py-1">
                              <button
                                onClick={() => updateQty(item.id, -1)}
                                className="rounded-lg p-1 text-stone-700 hover:bg-white"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="w-5 text-center text-sm font-bold">
                                {qty}
                              </span>
                              <button
                                onClick={() => updateQty(item.id, 1)}
                                className="rounded-lg p-1 text-stone-700 hover:bg-white"
                                aria-label="Increase quantity"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* Floating Cart Footer */}
          {!adminPreview && cartSummary.count > 0 && (
            <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-2xl px-4">
              <button
                onClick={() => setCheckoutOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl px-5 py-4 text-white shadow-xl transition hover:opacity-95"
                style={{ backgroundColor: restaurant.primaryColor }}
              >
                <div className="flex items-center gap-3">
                  <ShoppingBag className="h-5 w-5" />
                  <span className="text-sm font-bold">
                    {cartSummary.count} item{cartSummary.count > 1 ? 's' : ''} • Table #
                    {tableNumber}
                  </span>
                </div>
                <span className="text-base font-extrabold">
                  {formatCurrency(cartSummary.total, restaurant.currencySymbol)} → Order
                </span>
              </button>
            </div>
          )}

          {/* Guest Details + Cash/Online Checkout Modal (No Login Required) */}
          {checkoutOpen && (
            <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
              <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-stone-900">
                      Confirm Table #{tableNumber} Order
                    </h2>
                    <p className="text-xs text-stone-500">
                      No login needed — just share quick guest & payment details
                    </p>
                  </div>
                  <button
                    onClick={() => setCheckoutOpen(false)}
                    className="rounded-lg bg-stone-100 px-3 py-1 text-xs font-bold text-stone-600"
                  >
                    Close
                  </button>
                </div>

                <form onSubmit={handleSubmitOrder} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-700">
                        Your Name *
                      </label>
                      <input
                        required
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Rahul Sharma"
                        className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-700">
                        Mobile Number *
                      </label>
                      <input
                        required
                        type="tel"
                        value={customerMobile}
                        onChange={(e) => setCustomerMobile(e.target.value)}
                        placeholder="e.g. 9876543210"
                        className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Party Size: Adults + Children */}
                  <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-stone-700">
                      <Users className="h-4 w-4" />
                      How many persons at Table #{tableNumber}?
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs text-stone-600">
                          Adults *
                        </label>
                        <input
                          required
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="0"
                          value={adultsInput}
                          onChange={(e) =>
                            setAdultsInput(sanitizeGuestCountInput(e.target.value))
                          }
                          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-stone-600">
                          Children
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="0"
                          value={childrenInput}
                          onChange={(e) =>
                            setChildrenInput(sanitizeGuestCountInput(e.target.value))
                          }
                          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Payment Choice: Cash vs Online */}
                  <div>
                    <label className="mb-2 block text-xs font-bold text-stone-700">
                      Payment Source *
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentSource('CASH');
                          setRazorpaySheet(null);
                        }}
                        className={`flex flex-col items-start rounded-2xl border-2 p-3.5 text-left transition ${
                          paymentSource === 'CASH'
                            ? 'border-amber-600 bg-amber-50'
                            : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <Wallet className="h-5 w-5 text-amber-700" />
                          {paymentSource === 'CASH' && (
                            <Check className="h-4 w-4 text-amber-700" />
                          )}
                        </div>
                        <span className="mt-2 text-sm font-bold text-stone-900">
                          Cash
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Notify owner &amp; pay cash at table
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentSource('ONLINE')}
                        className={`flex flex-col items-start rounded-2xl border-2 p-3.5 text-left transition ${
                          paymentSource === 'ONLINE'
                            ? 'border-emerald-600 bg-emerald-50'
                            : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <CreditCard className="h-5 w-5 text-emerald-700" />
                          {paymentSource === 'ONLINE' && (
                            <Check className="h-4 w-4 text-emerald-700" />
                          )}
                        </div>
                        <span className="mt-2 text-sm font-bold text-stone-900">
                          Online (QR Payment)
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Scan / pay via QR in UPI app
                        </span>
                      </button>
                    </div>
                  </div>

                  {paymentSource === 'ONLINE' && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                        <Smartphone className="h-4 w-4" />
                        Select Payment App (Uses Payment QR)
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {(['GPay', 'PhonePe', 'Paytm', 'UPI'] as const).map((app) => (
                          <button
                            key={app}
                            type="button"
                            onClick={() => setUpiApp(app)}
                            className={`rounded-xl border py-2 text-xs font-bold transition ${
                              upiApp === app
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-emerald-200 bg-white text-emerald-900'
                            }`}
                          >
                            {app}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-emerald-800">
                        Generates the payment QR with your exact bill amount for{' '}
                        <strong>{upiApp}</strong>.
                      </p>
                    </div>
                  )}

                  {submitError && (
                    <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                      {submitError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-2xl py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:opacity-95 disabled:opacity-50"
                    style={{ backgroundColor: restaurant.primaryColor }}
                  >
                    {submitting
                      ? paymentSource === 'CASH'
                        ? 'Sending Cash Order to Owner...'
                        : `Opening ${upiApp} QR...`
                      : paymentSource === 'CASH'
                        ? `Continue with Cash • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`
                        : `Pay via ${upiApp} QR • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Real UPI App Payment Sheet (when Razorpay keys aren't configured in .env) */}
          {razorpaySheet && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-900">
                      QR PAYMENT • {upiApp}
                    </span>
                    <h3 className="mt-1.5 text-lg font-extrabold text-stone-900">
                      Pay{' '}
                      {formatCurrency(
                        razorpaySheet.rzp.totalAmount,
                        restaurant.currencySymbol,
                      )}{' '}
                      via {upiApp}
                    </h3>
                  </div>
                </div>

                <div className="mt-4 flex justify-between rounded-2xl bg-stone-50 p-4 text-xs text-stone-700">
                  <span>Pay To</span>
                  <strong>{razorpaySheet.rzp.restaurantName}</strong>
                </div>

                {razorpaySheet.rzp.upiQrDataUrl ? (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-4 text-center">
                      <img
                        src={razorpaySheet.rzp.upiQrDataUrl}
                        alt="Scan Payment QR"
                        className="h-48 w-48 rounded-xl border border-stone-200 bg-white object-contain p-1.5"
                      />
                      <p className="mt-2 text-xs font-bold text-stone-900">
                        Scan QR to Pay{' '}
                        {formatCurrency(
                          razorpaySheet.rzp.totalAmount,
                          restaurant.currencySymbol,
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        Order amount ({formatCurrency(razorpaySheet.rzp.totalAmount, restaurant.currencySymbol)}) is embedded automatically in this QR &amp; payment link.
                      </p>
                      {razorpaySheet.rzp.ownerUpiId && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                razorpaySheet.rzp.ownerUpiId || '',
                              );
                              setQrActionTip(
                                `Copied UPI ID (${razorpaySheet.rzp.ownerUpiId})! Paste in ${upiApp} → Pay UPI ID and enter ${formatCurrency(razorpaySheet.rzp.totalAmount, restaurant.currencySymbol)}.`,
                              );
                            } catch {
                              setQrActionTip(
                                `UPI ID: ${razorpaySheet.rzp.ownerUpiId}`,
                              );
                            }
                          }}
                          className="mt-2 rounded-lg border border-stone-300 bg-white px-3 py-1 text-[11px] font-bold text-stone-800 hover:bg-stone-100"
                        >
                          Copy UPI ID: {razorpaySheet.rzp.ownerUpiId}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!razorpaySheet.rzp.upiQrDataUrl) return;
                          const amountText = formatCurrency(
                            razorpaySheet.rzp.totalAmount,
                            restaurant.currencySymbol,
                          );
                          const outcome = launchPaymentAppDirectly({
                            upiUri: razorpaySheet.rzp.upiUri,
                            qrDataUrl: razorpaySheet.rzp.upiQrDataUrl,
                            upiApp,
                          });
                          if (outcome === 'chooser') {
                            setQrActionTip(
                              `Choose any payment app from your device popup to pay ${amountText}, then tap "I Have Paid — Notify Owner".`,
                            );
                          } else if (outcome === 'downloaded') {
                            setQrActionTip(
                              `QR saved! Open ${upiApp} → Scan QR → Upload from gallery for ${amountText}, then tap "I Have Paid — Notify Owner".`,
                            );
                          } else {
                            setQrActionTip(
                              `Opening ${upiApp}... Complete payment of ${amountText}, return here, and tap "I Have Paid — Notify Owner".`,
                            );
                          }
                        }}
                        className="flex items-center justify-center rounded-2xl bg-blue-600 px-3 py-3 text-center text-xs font-extrabold text-white shadow"
                      >
                        {upiApp === 'UPI'
                          ? 'Choose UPI App on Device'
                          : `Open ${upiApp} to Pay`}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!razorpaySheet.rzp.upiQrDataUrl) return;
                          downloadQrDataUrl(razorpaySheet.rzp.upiQrDataUrl);
                          setQrActionTip(
                            `QR saved! Open ${upiApp} → Scan any QR → Upload from gallery.`,
                          );
                        }}
                        className="flex items-center justify-center rounded-2xl border border-blue-600 bg-blue-50 px-3 py-3 text-center text-xs font-extrabold text-blue-800"
                      >
                        Save QR Image
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                      <span className="text-[11px] font-semibold text-stone-500">
                        Switch payment app:
                      </span>
                      {(['GPay', 'PhonePe', 'Paytm', 'UPI'] as const).map((appOption) => (
                        <button
                          key={appOption}
                          type="button"
                          onClick={() => {
                            setUpiApp(appOption);
                            if (!razorpaySheet.rzp.upiQrDataUrl) return;
                            const outcome = launchPaymentAppDirectly({
                              upiUri: razorpaySheet.rzp.upiUri,
                              qrDataUrl: razorpaySheet.rzp.upiQrDataUrl,
                              upiApp: appOption,
                            });
                            setQrActionTip(
                              outcome === 'chooser'
                                ? 'Opening device payment app selector... After paying, tap "I Have Paid — Notify Owner".'
                                : `Opening ${appOption}... After paying, tap "I Have Paid — Notify Owner".`,
                            );
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                            upiApp === appOption
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-stone-300 bg-stone-50 text-stone-800 hover:bg-stone-100'
                          }`}
                        >
                          {appOption === 'UPI' ? 'All UPI Apps' : appOption}
                        </button>
                      ))}
                    </div>

                    {qrActionTip && (
                      <p className="rounded-xl bg-blue-50 px-3 py-2 text-[11px] font-semibold text-blue-900">
                        {qrActionTip}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                    The restaurant owner hasn&apos;t added a UPI QR yet. Ask
                    the owner to add it in the Owner App under <strong>UPI &amp; QR</strong>.
                  </p>
                )}

                {upiSheetError && (
                  <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {upiSheetError}
                  </p>
                )}

                <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                  After paying, tap <strong>I Have Paid — Notify Owner</strong>. Your order &amp; kitchen timer start once the owner confirms payment arrived on their app.
                </p>

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRazorpaySheet(null)}
                    className="flex-1 rounded-2xl border border-stone-300 py-3 text-xs font-bold text-stone-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting || !razorpaySheet.rzp.upiQrDataUrl}
                    onClick={async () => {
                      setUpiSheetError(null);
                      setSubmitting(true);
                      try {
                        await finalizeOrder({
                          items: razorpaySheet.items,
                        });
                      } catch (err) {
                        setUpiSheetError(
                          err instanceof Error ? err.message : 'Unable to submit payment confirmation',
                        );
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="flex-1 rounded-2xl bg-emerald-600 py-3 text-xs font-extrabold text-white shadow disabled:opacity-50"
                  >
                    {submitting ? 'Notifying Owner...' : 'I Have Paid — Notify Owner'}
                  </button>
                </div>
              </div>
            </div>
          )}
          </>
        ))}

      {receiptData && (
        <OrderReceiptModal
          restaurant={receiptData.restaurant}
          order={receiptData.order}
          onClose={() => setReceiptData(null)}
        />
      )}
    </main>
  );
}
