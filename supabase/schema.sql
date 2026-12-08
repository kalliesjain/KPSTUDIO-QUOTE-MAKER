-- KP Studio Quotation Builder - Supabase PostgreSQL Schema & RLS Policies
-- Run once on project: yycpbzyabfzphqhesuhu

-- 1. Team Users & Approval Status
CREATE TABLE IF NOT EXISTS public.team_users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT 'Team Member',
  role TEXT NOT NULL DEFAULT 'sales_executive' CHECK (role IN ('admin', 'sales_executive', 'manager')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('active', 'pending', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  approved_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_team_users_email_lower ON public.team_users (LOWER(email));

-- 2. Product Catalog (7,000+ GROHE / LIXIL SKUs)
CREATE TABLE IF NOT EXISTS public.products (
  doc_id TEXT PRIMARY KEY,
  sku_code TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  design_group TEXT NOT NULL DEFAULT '',
  brand TEXT,
  price_segment TEXT,
  mrp NUMERIC NOT NULL DEFAULT 0,
  dp NUMERIC NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'Active',
  country_of_origin TEXT,
  product_type TEXT,
  product_type_group TEXT,
  finish TEXT,
  image_url TEXT,
  has_photo BOOLEAN NOT NULL DEFAULT FALSE,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  uploaded_by TEXT,
  photo_uploaded_by TEXT,
  photo_updated_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_sku_code ON public.products (sku_code);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON public.products (updated_at DESC);

-- 3. Isolated Product Photos (fast on-demand SKU thumbnails)
CREATE TABLE IF NOT EXISTS public.product_photos (
  sku_key TEXT PRIMARY KEY,
  sku_code TEXT NOT NULL,
  photo_data TEXT,
  image_url TEXT,
  uploaded_by TEXT,
  size_bytes INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Quotations & Revision History / Follow-ups
CREATE TABLE IF NOT EXISTS public.quotations (
  id TEXT PRIMARY KEY,
  quote_number TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  revision_note TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT 'Unnamed Customer',
  customer_phone TEXT NOT NULL DEFAULT '-',
  architect_name TEXT NOT NULL DEFAULT '',
  project_address TEXT NOT NULL DEFAULT '',
  total_amount NUMERIC NOT NULL DEFAULT 0,
  total_mrp NUMERIC NOT NULL DEFAULT 0,
  item_count INTEGER NOT NULL DEFAULT 0,
  sales_executive TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  user_email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  pipeline_status TEXT NOT NULL DEFAULT 'Draft',
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  next_follow_up_date TEXT NOT NULL DEFAULT '',
  last_follow_up_at TEXT NOT NULL DEFAULT '',
  last_follow_up_note TEXT NOT NULL DEFAULT '',
  last_follow_up_by TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quotations_updated_at ON public.quotations (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotations_archived ON public.quotations (archived);

-- 5. Showroom Branding & Terms Settings
CREATE TABLE IF NOT EXISTS public.showroom_settings (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- Helper Functions for Row-Level Security (RLS)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT LOWER(COALESCE(auth.jwt() ->> 'email', ''));
$$;

CREATE OR REPLACE FUNCTION public.is_admin_team_member()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    public.current_user_email() = 'kalliesjn007@gmail.com'
    OR EXISTS (
      SELECT 1
      FROM public.team_users u
      WHERE (u.uid = auth.uid()::text OR LOWER(u.email) = public.current_user_email())
        AND u.role = 'admin'
        AND u.status = 'active'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_team_member()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    public.is_admin_team_member()
    OR EXISTS (
      SELECT 1
      FROM public.team_users u
      WHERE (u.uid = auth.uid()::text OR LOWER(u.email) = public.current_user_email())
        AND u.status = 'active'
    )
  );
$$;

-- -------------------------------------------------------------
-- Enable RLS & Policies
-- -------------------------------------------------------------
ALTER TABLE public.team_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.showroom_settings ENABLE ROW LEVEL SECURITY;

-- team_users policies
DROP POLICY IF EXISTS "Users can read own or admin reads all" ON public.team_users;
CREATE POLICY "Users can read own or admin reads all"
  ON public.team_users FOR SELECT
  TO authenticated
  USING (
    uid = auth.uid()::text
    OR LOWER(email) = public.current_user_email()
    OR public.is_approved_team_member()
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.team_users;
CREATE POLICY "Users can insert own profile"
  ON public.team_users FOR INSERT
  TO authenticated
  WITH CHECK (
    uid = auth.uid()::text
    OR LOWER(email) = public.current_user_email()
    OR public.is_admin_team_member()
  );

DROP POLICY IF EXISTS "Admins can update any user or user links uid" ON public.team_users;
CREATE POLICY "Admins can update any user or user links uid"
  ON public.team_users FOR UPDATE
  TO authenticated
  USING (
    public.is_admin_team_member()
    OR LOWER(email) = public.current_user_email()
  )
  WITH CHECK (
    public.is_admin_team_member()
    OR LOWER(email) = public.current_user_email()
  );

-- products policies
DROP POLICY IF EXISTS "Approved team can read products" ON public.products;
CREATE POLICY "Approved team can read products"
  ON public.products FOR SELECT
  TO authenticated
  USING (public.is_approved_team_member());

DROP POLICY IF EXISTS "Approved team can write products" ON public.products;
CREATE POLICY "Approved team can write products"
  ON public.products FOR ALL
  TO authenticated
  USING (public.is_approved_team_member())
  WITH CHECK (public.is_approved_team_member());

-- product_photos policies
DROP POLICY IF EXISTS "Approved team can read photos" ON public.product_photos;
CREATE POLICY "Approved team can read photos"
  ON public.product_photos FOR SELECT
  TO authenticated
  USING (public.is_approved_team_member());

DROP POLICY IF EXISTS "Approved team can write photos" ON public.product_photos;
CREATE POLICY "Approved team can write photos"
  ON public.product_photos FOR ALL
  TO authenticated
  USING (public.is_approved_team_member())
  WITH CHECK (public.is_approved_team_member());

-- quotations policies
DROP POLICY IF EXISTS "Approved team can access quotations" ON public.quotations;
CREATE POLICY "Approved team can access quotations"
  ON public.quotations FOR ALL
  TO authenticated
  USING (public.is_approved_team_member())
  WITH CHECK (public.is_approved_team_member());

-- showroom_settings policies
DROP POLICY IF EXISTS "Approved team can access showroom settings" ON public.showroom_settings;
CREATE POLICY "Approved team can access showroom settings"
  ON public.showroom_settings FOR ALL
  TO authenticated
  USING (public.is_approved_team_member())
  WITH CHECK (public.is_approved_team_member());

-- Realtime publications (for team users & quotations)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'quotations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.quotations;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_users'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_users;
  END IF;
END $$;
