-- 019: let an AVP read back a centre in the same statement that creates it
-- (INSERT ... RETURNING could not see the new row through can_access_tc).
drop policy if exists tc_read on public.training_centres;
create policy tc_read on public.training_centres
  for select to authenticated
  using (
    app.can_access_tc(id)
    or app.in_state_scope(state_id)
    or app.has_scope('tp', tp_id)
  );
