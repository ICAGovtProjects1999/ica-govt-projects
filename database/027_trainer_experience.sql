-- 027: work experience of a trainer, with documents (experience letter, relieving letter, salary slip ...) attached to each entry.
-- Safe to run once on top of 025 and 026.

create table if not exists public.trainer_experience (
  id            uuid primary key default gen_random_uuid(),
  trainer_id    uuid not null references public.trainers(id) on delete cascade,
  organization  text not null,
  designation   text not null,
  from_date     date not null,
  to_date       date,                       -- empty = still working there
  details       text,
  created_at    timestamptz not null default now(),
  check (to_date is null or to_date >= from_date)
);
create index if not exists trainer_experience_trainer_idx on public.trainer_experience (trainer_id);
alter table public.trainer_experience enable row level security;

drop policy if exists trainer_exp_read on public.trainer_experience;
create policy trainer_exp_read on public.trainer_experience for select to authenticated using (app.trainer_can_view(trainer_id));
drop policy if exists trainer_exp_write on public.trainer_experience;
create policy trainer_exp_write on public.trainer_experience for all to authenticated
  using (app.trainer_can_edit(trainer_id)) with check (app.trainer_can_edit(trainer_id));

drop trigger if exists audit_trainer_experience on public.trainer_experience;
create trigger audit_trainer_experience after insert or update or delete on public.trainer_experience for each row execute function app.audit_row();

-- documents can now belong to one experience entry
alter table public.trainer_documents add column if not exists experience_id uuid references public.trainer_experience(id) on delete cascade;
alter table public.trainer_documents drop constraint if exists trainer_documents_doc_type_check;
alter table public.trainer_documents add constraint trainer_documents_doc_type_check
  check (doc_type in ('photo','aadhaar','bank_proof','tot_certificate','qual_10','qual_12','qualification','other','experience'));
drop index if exists public.trainer_docs_single_uq;
create unique index trainer_docs_single_uq on public.trainer_documents (trainer_id, doc_type) where doc_type not in ('qualification','other','experience');
alter table public.trainer_documents drop constraint if exists trainer_documents_experience_chk;
alter table public.trainer_documents add constraint trainer_documents_experience_chk
  check ((doc_type = 'experience') = (experience_id is not null));
