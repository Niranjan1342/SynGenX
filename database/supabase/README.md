## Supabase setup

### Tables

Run `schema.sql` in the Supabase SQL editor to create:

- `public.users` (app metadata; references `auth.users`)
- `public.datasets`
- `public.analysis_results`
- `public.synthetic_datasets`
- `public.reports`

### Storage buckets

Create the following buckets in Supabase Storage:

- `datasets`
- `synthetic-datasets`
- `reports`

### RLS policies

Row Level Security is enabled in `schema.sql`. Policies will be added in step 5 once the auth flow and API access patterns are finalized.

