-- 026_banks_and_trainer_fields.sql
-- Why: (1) a list of banks (a dropdown in the trainer profile) that an AVP or the Head can add to; (2) the TOT certificate
-- expiry date on the trainer profile; (3) PAN becomes mandatory for submitting a trainer profile.
create table if not exists public.banks (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists banks_name_uq on public.banks (lower(name));
alter table public.banks enable row level security;
drop policy if exists banks_read on public.banks;
create policy banks_read on public.banks for select to authenticated using (true);
drop policy if exists banks_add on public.banks;
create policy banks_add on public.banks for insert to authenticated with check (app.has_role('ZONE_COMMANDER') or app.is_admin());
drop policy if exists banks_admin_change on public.banks;
create policy banks_admin_change on public.banks for update to authenticated using (app.is_admin()) with check (app.is_admin());
drop policy if exists banks_admin_delete on public.banks;
create policy banks_admin_delete on public.banks for delete to authenticated using (app.is_admin());
drop trigger if exists audit_banks on public.banks;
create trigger audit_banks after insert or update or delete on public.banks for each row execute function app.audit_row();

insert into public.banks (name) values
  ('State Bank of India'),
  ('Punjab National Bank'),
  ('Bank of Baroda'),
  ('Canara Bank'),
  ('Union Bank of India'),
  ('Bank of India'),
  ('Indian Bank'),
  ('Central Bank of India'),
  ('Indian Overseas Bank'),
  ('UCO Bank'),
  ('Bank of Maharashtra'),
  ('Punjab & Sind Bank'),
  ('HDFC Bank'),
  ('ICICI Bank'),
  ('Axis Bank'),
  ('Kotak Mahindra Bank'),
  ('IndusInd Bank'),
  ('Yes Bank'),
  ('IDFC FIRST Bank'),
  ('IDBI Bank'),
  ('Federal Bank'),
  ('South Indian Bank'),
  ('Karnataka Bank'),
  ('Karur Vysya Bank'),
  ('City Union Bank'),
  ('Tamilnad Mercantile Bank'),
  ('RBL Bank'),
  ('Bandhan Bank'),
  ('CSB Bank'),
  ('DCB Bank'),
  ('Dhanlaxmi Bank'),
  ('Jammu & Kashmir Bank'),
  ('Nainital Bank'),
  ('AU Small Finance Bank'),
  ('Equitas Small Finance Bank'),
  ('Ujjivan Small Finance Bank'),
  ('Jana Small Finance Bank'),
  ('Suryoday Small Finance Bank'),
  ('ESAF Small Finance Bank'),
  ('Utkarsh Small Finance Bank'),
  ('Capital Small Finance Bank'),
  ('North East Small Finance Bank'),
  ('Shivalik Small Finance Bank'),
  ('India Post Payments Bank'),
  ('Airtel Payments Bank'),
  ('Fino Payments Bank'),
  ('Jio Payments Bank'),
  ('NSDL Payments Bank'),
  ('Standard Chartered Bank'),
  ('HSBC Bank'),
  ('Citibank'),
  ('DBS Bank India'),
  ('Deutsche Bank'),
  ('Baroda Gujarat Gramin Bank'),
  ('Baroda Rajasthan Kshetriya Gramin Bank'),
  ('Baroda UP Bank'),
  ('Uttar Bihar Gramin Bank'),
  ('Madhya Bihar Gramin Bank'),
  ('Andhra Pradesh Grameena Bank'),
  ('Andhra Pragathi Grameena Bank'),
  ('Chaitanya Godavari Grameena Bank'),
  ('Saptagiri Grameena Bank'),
  ('Telangana Grameena Bank'),
  ('Karnataka Grameena Bank'),
  ('Karnataka Vikas Grameena Bank'),
  ('Pragathi Krishna Gramin Bank'),
  ('Kerala Gramin Bank'),
  ('Tamil Nadu Grama Bank'),
  ('Puducherry Grama Bank'),
  ('Aryavart Bank'),
  ('Prathama UP Gramin Bank'),
  ('Himachal Pradesh Gramin Bank'),
  ('Punjab Gramin Bank'),
  ('Sarva Haryana Gramin Bank'),
  ('Maharashtra Gramin Bank'),
  ('Vidarbha Konkan Gramin Bank'),
  ('Madhya Pradesh Gramin Bank'),
  ('Chhattisgarh Rajya Gramin Bank'),
  ('Odisha Gramya Bank'),
  ('Utkal Grameen Bank'),
  ('Bangiya Gramin Vikash Bank'),
  ('Paschim Banga Gramin Bank'),
  ('Assam Gramin Vikash Bank'),
  ('Jharkhand Rajya Gramin Bank'),
  ('Uttarakhand Gramin Bank'),
  ('Rajasthan Marudhara Gramin Bank'),
  ('Jammu & Kashmir Grameen Bank'),
  ('Ellaquai Dehati Bank'),
  ('Meghalaya Rural Bank'),
  ('Tripura Gramin Bank'),
  ('Mizoram Rural Bank'),
  ('Arunachal Pradesh Rural Bank'),
  ('Manipur Rural Bank'),
  ('Nagaland Rural Bank'),
  ('Gujarat State Co-operative Bank'),
  ('Ahmedabad District Co-operative Bank'),
  ('Ahmedabad Mercantile Co-operative Bank'),
  ('Kalupur Commercial Co-operative Bank'),
  ('Rajkot Nagarik Sahakari Bank'),
  ('Nutan Nagarik Sahakari Bank'),
  ('Saraswat Co-operative Bank'),
  ('Cosmos Co-operative Bank'),
  ('Bharat Co-operative Bank'),
  ('Abhyudaya Co-operative Bank')
on conflict do nothing;

alter table public.trainers add column if not exists tot_expiry_date date;

create or replace function app.trainer_missing(p_trainer uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare t public.trainers; v text[] := '{}'; d text;
begin
  select * into t from public.trainers where id = p_trainer;
  if t.id is null then return array['trainer not found']; end if;
  if coalesce(t.full_name,'') = '' then v := array_append(v, 'full name'::text); end if;
  if coalesce(t.father_name,'') = '' then v := array_append(v, 'father / spouse name'::text); end if;
  if t.dob is null then v := array_append(v, 'date of birth'::text); end if;
  if t.gender is null then v := array_append(v, 'gender'::text); end if;
  if t.mobile is null then v := array_append(v, 'mobile number'::text); end if;
  if coalesce(t.email,'') = '' then v := array_append(v, 'email'::text); end if;
  if coalesce(t.addr_line,'') = '' or coalesce(t.addr_city,'') = '' or coalesce(t.addr_district,'') = '' or coalesce(t.addr_state,'') = '' or t.addr_pincode is null then v := array_append(v, 'complete current address'::text); end if;
  if not t.perm_same and (coalesce(t.perm_line,'') = '' or coalesce(t.perm_city,'') = '' or coalesce(t.perm_district,'') = '' or coalesce(t.perm_state,'') = '' or t.perm_pincode is null) then v := array_append(v, 'complete permanent address'::text); end if;
  if t.pan_no is null then v := array_append(v, 'PAN'::text); end if;
  if t.aadhaar_no is null then v := array_append(v, 'Aadhaar number'::text); end if;
  if coalesce(t.tr_id,'') = '' then v := array_append(v, 'TR ID'::text); end if;
  if coalesce(t.tot_certificate_no,'') = '' then v := array_append(v, 'TOT certificate number'::text); end if;
  if coalesce(t.bank_holder,'') = '' or coalesce(t.bank_name,'') = '' or coalesce(t.bank_account_no,'') = '' or t.bank_ifsc is null then v := array_append(v, 'bank details (holder, bank, account number, IFSC)'::text); end if;
  if not exists (select 1 from public.trainer_qualifications where trainer_id = p_trainer and level = '10th') then v := array_append(v, '10th qualification details'::text); end if;
  if not exists (select 1 from public.trainer_qualifications where trainer_id = p_trainer and level = '12th') then v := array_append(v, '12th qualification details'::text); end if;
  for d in select unnest(array['photo','aadhaar','bank_proof','tot_certificate','qual_10','qual_12']) loop
    if not exists (select 1 from public.trainer_documents where trainer_id = p_trainer and doc_type = d) then
      v := array_append(v, (case d when 'photo' then 'photo' when 'aadhaar' then 'Aadhaar card' when 'bank_proof' then 'bank passbook front page or cancelled cheque'
                 when 'tot_certificate' then 'TOT certificate' when 'qual_10' then '10th marksheet / certificate' else '12th marksheet / certificate' end)::text);
    end if;
  end loop;
  return v;
end;
$$;
