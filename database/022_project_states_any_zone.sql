-- 022: a project (work order) can have targets in states of any zone. The AVP who creates it may add any state;
-- visibility stays zone-wise (each AVP sees the project through the states of their own zone) and centres stay zone-wise.
drop policy if exists project_states_edit on public.project_states;
create policy project_states_edit on public.project_states
  for all to authenticated
  using (app.project_can_edit(project_id))
  with check (app.project_can_edit(project_id));
