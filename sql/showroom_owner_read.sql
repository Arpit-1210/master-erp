-- Lets the Master ERP (owner@gfpl.com / admin@gfpl.com) READ Showroom bills. Read only.
drop policy if exists "master read sales" on sr_sales;
drop policy if exists "master read sale items" on sr_sale_items;
create policy "master read sales" on sr_sales for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email','')) in ('admin@gfpl.com','owner@gfpl.com'));
create policy "master read sale items" on sr_sale_items for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email','')) in ('admin@gfpl.com','owner@gfpl.com'));
