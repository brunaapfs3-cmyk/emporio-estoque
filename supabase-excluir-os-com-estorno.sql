-- Exclusão segura de O.S. sem recebimentos.
-- Devolve as peças ao estoque e registra cada devolução no histórico.
create or replace function public.emporio_delete_service_order(p_order_id bigint)
returns void
language plpgsql
security invoker
set search_path=public
as $$
declare
  v_order public.emporio_service_orders;
  v_item record;
  v_before numeric(14,3);
begin
  if not public.emporio_is_member() then
    raise exception 'Acesso não autorizado.';
  end if;

  select * into v_order
  from public.emporio_service_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Ordem de serviço não encontrada.';
  end if;

  if exists (
    select 1 from public.emporio_service_order_payments
    where order_id = p_order_id
  ) then
    raise exception 'Esta O.S. possui recebimentos. Altere a situação para Cancelada para preservar o histórico financeiro.';
  end if;

  if v_order.stock_deducted then
  for v_item in
    select product_id, description, qty
    from public.emporio_service_order_items
    where order_id = p_order_id
      and item_type = 'part'
      and product_id is not null
    order by product_id
  loop
    select stock into v_before
    from public.emporio_products
    where id = v_item.product_id
    for update;

    if not found then
      raise exception 'Produto vinculado à O.S. não encontrado; exclusão cancelada para proteger o estoque.';
    end if;

    update public.emporio_products
    set stock = stock + v_item.qty,
        updated_at = now()
    where id = v_item.product_id;

    insert into public.emporio_movements
      (product_id, movement_type, qty, stock_before, stock_after,
       reason, note, reference, created_by)
    values
      (v_item.product_id, 'in', v_item.qty, v_before, v_before + v_item.qty,
       'Estorno por exclusão de O.S.',
       'Devolução automática de peça: ' || coalesce(v_item.description, ''),
       'EXCLUSÃO OS ' || v_order.order_number, auth.uid());
  end loop;
  end if;

  delete from public.emporio_service_orders where id = p_order_id;
end;
$$;

grant execute on function public.emporio_delete_service_order(bigint) to authenticated;
