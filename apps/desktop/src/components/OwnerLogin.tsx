import { useState } from 'react';
import type { RestaurantBranding } from '@cafe-qr/shared';
import { Monitor } from 'lucide-react';
import { loginOwner, WEB_BASE_URL } from '../lib/api';

interface OwnerLoginProps {
  onSuccess: (session: {
    token: string;
    restaurant: RestaurantBranding;
    ownerName: string;
  }) => void;
}

export function OwnerLogin({ onSuccess }: OwnerLoginProps) {
  const [restaurantCode, setRestaurantCode] = useState('RST-1001');
  const [email, setEmail] = useState('owner@brewhaven.cafe');
  const [password, setPassword] = useState('password123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setLoading(true);
      const result = await loginOwner({ restaurantCode, email, password });
      onSuccess({
        token: result.token,
        restaurant: result.restaurant,
        ownerName: result.owner.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: '#1c1917',
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: '100%',
          maxWidth: 420,
          background: '#ffffff',
          borderRadius: 20,
          padding: 28,
          boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: '#7c2d12',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Monitor size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
              Owner Desktop App
            </h1>
            <p style={{ margin: 0, fontSize: 12, color: '#78716c' }}>
              Connect with your Restaurant ID for live alerts
            </p>
          </div>
        </div>

        <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
          <label style={{ fontSize: 12, fontWeight: 700 }}>
            User ID (Restaurant ID)
            <input
              required
              value={restaurantCode}
              onChange={(e) => setRestaurantCode(e.target.value.toUpperCase())}
              placeholder="e.g. RST-1001"
              style={inputStyle}
            />
          </label>

          <label style={{ fontSize: 12, fontWeight: 700 }}>
            Gmail / Email ID
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={inputStyle}
            />
          </label>

          <label style={{ fontSize: 12, fontWeight: 700 }}>
            Password
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />
          </label>
        </div>

        {error && (
          <p
            style={{
              marginTop: 12,
              padding: '8px 12px',
              borderRadius: 10,
              background: '#fef2f2',
              color: '#b91c1c',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          style={{
            marginTop: 18,
            width: '100%',
            padding: '12px 16px',
            borderRadius: 12,
            border: 'none',
            background: '#7c2d12',
            color: '#fff',
            fontWeight: 800,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          {loading ? 'Connecting...' : 'Sign In to Restaurant'}
        </button>

        <div
          style={{
            marginTop: 16,
            paddingTop: 12,
            borderTop: '1px solid #e7e5e4',
            display: 'flex',
            gap: 8,
            fontSize: 11,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setRestaurantCode('RST-1001');
              setEmail('owner@brewhaven.cafe');
              setPassword('password123');
            }}
            style={demoBtnStyle}
          >
            Fill Brew Haven (RST-1001)
          </button>
          <button
            type="button"
            onClick={() => {
              setRestaurantCode('RST-1002');
              setEmail('owner@spicegarden.cafe');
              setPassword('password123');
            }}
            style={demoBtnStyle}
          >
            Fill Spice Garden (RST-1002)
          </button>
        </div>

        <p
          style={{
            margin: '12px 0 0',
            textAlign: 'center',
            fontSize: 11,
            color: '#78716c',
          }}
        >
          Admin? Create a new Café &amp; Restaurant ID at{' '}
          <a
            href={`${WEB_BASE_URL}/super-admin`}
            target="_blank"
            rel="noreferrer"
            style={{ color: '#7c2d12', fontWeight: 700 }}
          >
            {WEB_BASE_URL}/super-admin
          </a>
        </p>
      </form>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  marginTop: 4,
  padding: '10px 12px',
  borderRadius: 10,
  border: '1px solid #d6d3d1',
  fontSize: 13,
};

const demoBtnStyle: React.CSSProperties = {
  flex: 1,
  padding: '6px 8px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  background: '#fafaf9',
  cursor: 'pointer',
  fontWeight: 600,
};
