-- Lets owner@gfpl.com READ Unit Transfer data (Master ERP summary). Read only.
drop policy if exists "transfers owner read" on ut_transfers;
drop policy if exists "items owner read" on ut_items;
create policy "transfers owner read" on ut_transfers for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email','')) = 'owner@gfpl.com');
create policy "items owner read" on ut_items for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email','')) = 'owner@gfpl.com');
