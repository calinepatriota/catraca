CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('participant','organizer'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY,
  organizer_id text NOT NULL REFERENCES users(id),
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  location text NOT NULL,
  capacity integer NOT NULL CHECK (capacity >= 1),
  price_cents integer NOT NULL CHECK (price_cents > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tickets (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  event_id text NOT NULL REFERENCES events(id),
  user_id text REFERENCES users(id),          -- null para compras pela API de parceiros
  buyer_email text NOT NULL,
  price_cents integer NOT NULL,               -- preço vigente no momento da compra
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  checked_in boolean NOT NULL DEFAULT false,
  gateway_outcome text NOT NULL CHECK (gateway_outcome IN ('approved','declined')),
  gateway_due_at timestamptz NOT NULL,        -- quando o gateway simulado "responde"
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_event_idx ON tickets(event_id, status);
CREATE INDEX IF NOT EXISTS tickets_due_idx ON tickets(gateway_due_at) WHERE status = 'pending';
