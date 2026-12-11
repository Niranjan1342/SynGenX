-- DataFabriX Supabase schema (public)
-- Note: Supabase auth users are in auth.users. We keep app metadata in public.users.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  full_name text,
  org text
);

create table if not exists public.datasets (
  id uuid primary key default gen_random_uuid(),
  -- Nullable until auth wiring (Step 5). Will be enforced via RLS/policies later.
  user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  filename text not null,
  storage_bucket text not null default 'datasets',
  storage_path text not null,

  row_count int,
  column_count int,
  columns jsonb,
  target_column text,
  dataset_hash text,

  status text not null default 'uploaded' -- uploaded | analyzed | synthetic_generated | models_trained | report_ready
);

create index if not exists datasets_user_id_idx on public.datasets(user_id);
create index if not exists datasets_created_at_idx on public.datasets(created_at desc);

create table if not exists public.analysis_results (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.datasets(id) on delete cascade,
  created_at timestamptz not null default now(),

  preprocessing_summary jsonb,
  analytics jsonb,
  dataset_quality jsonb,
  insights jsonb
);

create index if not exists analysis_results_dataset_id_idx on public.analysis_results(dataset_id);

create table if not exists public.synthetic_datasets (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.datasets(id) on delete cascade,
  created_at timestamptz not null default now(),

  rows_requested int not null,
  storage_bucket text not null default 'synthetic-datasets',
  storage_path text not null,

  similarity jsonb
);

create index if not exists synthetic_datasets_dataset_id_idx on public.synthetic_datasets(dataset_id);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.datasets(id) on delete cascade,
  created_at timestamptz not null default now(),

  storage_bucket text not null default 'reports',
  storage_path text not null,

  report_meta jsonb
);

create index if not exists reports_dataset_id_idx on public.reports(dataset_id);

-- Enable RLS (policies will be added when wiring auth in step 5)
alter table public.users enable row level security;
alter table public.datasets enable row level security;
alter table public.analysis_results enable row level security;
alter table public.synthetic_datasets enable row level security;
alter table public.reports enable row level security;

