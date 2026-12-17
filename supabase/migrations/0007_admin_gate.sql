-- Remembers wrong admin-gate tries so the gate can lock after too many.
-- Only the server can read or write this table.
create table public.admin_gate_failures (
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index admin_gate_failures_ip_at on public.admin_gate_failures (ip, at);

alter table public.admin_gate_failures enable row level security;
revoke all on public.admin_gate_failures from anon, authenticated;
grant all on public.admin_gate_failures to service_role;
