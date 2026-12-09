-- Edição segura dos itens de uma O.S. já aberta.
-- Reexecutável: substitui somente a função de edição.
create or replace function public.emporio_update_service_order_items(
  p_order_id bigint,
  p_items jsonb
) returns jsonb
language plpgsql
security invoker
set search_path=public
as $$
declare
  v_order public.emporio_service_orders;
  v_item jsonb;
  v_product public.emporio_products;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line numeric(14,2);
  v_parts numeric(14,2):=0;
  v_labor numeric(14,2):=0;
  v_total numeric(14,2);
  v_paid_parts numeric(14,2):=0;
  v_paid_labor numeric(14,2):=0;
  v_number bigint;
  v_old record;
  v_new_qty numeric(14,3);
  v_delta numeric(14,3);
  v_after numeric(14,3);
begin
  if not public.emporio_is_member() then
    raise exception 'Acesso não autorizado.';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'A lista de itens é inválida.';
  end if;

  select * into v_order
  from public.emporio_service_orders
  where id=p_order_id
  for update;
  if not found then raise exception 'Ordem de serviço não encontrada.'; end if;
  if v_order.status not in ('open','in_progress','waiting_parts') then
    raise exception 'Só é possível editar itens de O.S. aberta, em andamento ou aguardando peça.';
  end if;

  select coalesce(sum(parts_amount),0),coalesce(sum(labor_amount),0)
    into v_paid_parts,v_paid_labor
  from public.emporio_service_order_payments
  where order_id=p_order_id;

  -- Valida a lista inteira antes de alterar estoque ou itens.
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_extract_path_text(v_item,'item_type') not in ('part','labor') then
      raise exception 'Tipo de item inválido.';
    end if;
    v_qty:=coalesce(nullif(jsonb_extract_path_text(v_item,'qty'),''),'1')::numeric;
    v_price:=coalesce(nullif(jsonb_extract_path_text(v_item,'unit_price'),''),'0')::numeric;
    if v_qty not between 0.001 and 99999999999 or v_price not between 0 and 999999999999 then
      raise exception 'Confira quantidade e valor dos itens.';
    end if;
    if jsonb_extract_path_text(v_item,'item_type')='part' then
      if nullif(jsonb_extract_path_text(v_item,'product_id'),'') is null then
        raise exception 'Selecione um produto para cada peça.';
      end if;
      select * into v_product
      from public.emporio_products
      where id=(jsonb_extract_path_text(v_item,'product_id'))::bigint and active=true;
      if not found then raise exception 'Produto não encontrado ou inativo.'; end if;
      v_parts:=v_parts+round(v_qty*v_price,2);
    else
      if length(trim(coalesce(jsonb_extract_path_text(v_item,'description'),'')))=0 then
        raise exception 'Informe a descrição do serviço.';
      end if;
      v_labor:=v_labor+round(v_qty*v_price,2);
    end if;
  end loop;

  if v_parts+0.001 < v_paid_parts then
    raise exception 'O valor das peças não pode ficar abaixo do que já foi recebido para peças (%).',v_paid_parts;
  end if;
  if v_labor+0.001 < v_paid_labor then
    raise exception 'O valor da mão de obra/serviços não pode ficar abaixo do que já foi recebido (%).',v_paid_labor;
  end if;

  -- Só ajusta estoque quando as peças desta O.S. já foram baixadas.
  -- O.S. abertas mantêm o estoque até a conclusão/entrega.
  if v_order.stock_deducted then
  -- Ajusta estoque pela diferença entre quantidades antigas e novas por produto.
  for v_old in
    select product_id,sum(qty)::numeric(14,3) as old_qty
    from public.emporio_service_order_items
    where order_id=p_order_id and item_type='part' and product_id is not null
    group by product_id
  loop
    select coalesce(sum((jsonb_extract_path_text(j.value,'qty'))::numeric),0)::numeric(14,3)
      into v_new_qty
    from jsonb_array_elements(p_items) as j(value)
    where jsonb_extract_path_text(j.value,'item_type')='part'
      and (jsonb_extract_path_text(j.value,'product_id'))::bigint=v_old.product_id;
    v_delta:=v_old.old_qty-coalesce(v_new_qty,0);
    if v_delta>0 then
      select * into v_product from public.emporio_products where id=v_old.product_id for update;
      v_after:=v_product.stock+v_delta;
      update public.emporio_products set stock=v_after,updated_at=now() where id=v_product.id;
      insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
      values(v_product.id,case when v_delta>0 then 'in' else 'out' end,abs(v_delta),v_product.stock,v_after,
        'Ajuste de itens da O.S.','OS '||v_order.order_number,auth.uid());
    end if;
  end loop;

  -- Desconta do estoque os produtos que foram acrescentados ou tiveram quantidade aumentada.
  for v_old in
    select (jsonb_extract_path_text(j.value,'product_id'))::bigint as product_id,
           sum((jsonb_extract_path_text(j.value,'qty'))::numeric)::numeric(14,3) as new_qty
    from jsonb_array_elements(p_items) as j(value)
    where jsonb_extract_path_text(j.value,'item_type')='part'
    group by (jsonb_extract_path_text(j.value,'product_id'))::bigint
  loop
    select coalesce(sum(qty),0)::numeric(14,3) into v_new_qty
    from public.emporio_service_order_items
    where order_id=p_order_id and item_type='part' and product_id=v_old.product_id;
    v_delta:=v_old.new_qty-coalesce(v_new_qty,0);
    if v_delta>0 then
      select * into v_product from public.emporio_products where id=v_old.product_id for update;
      v_after:=v_product.stock-v_delta;
      update public.emporio_products set stock=v_after,updated_at=now() where id=v_product.id;
      insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
      values(v_product.id,'out',v_delta,v_product.stock,v_after,'Ajuste de itens da O.S.','OS '||v_order.order_number,auth.uid());
    end if;
  end loop;

  end if;

  delete from public.emporio_service_order_items where order_id=p_order_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty:=coalesce(nullif(jsonb_extract_path_text(v_item,'qty'),''),'1')::numeric;
    v_price:=coalesce(nullif(jsonb_extract_path_text(v_item,'unit_price'),''),'0')::numeric;
    v_line:=round(v_qty*v_price,2);
    if jsonb_extract_path_text(v_item,'item_type')='part' then
      select * into v_product from public.emporio_products
      where id=(jsonb_extract_path_text(v_item,'product_id'))::bigint;
      insert into public.emporio_service_order_items(order_id,product_id,item_type,description,qty,unit_price,unit_cost,line_total)
      values(p_order_id,v_product.id,'part',v_product.name,v_qty,v_price,v_product.cost,v_line);
    else
      insert into public.emporio_service_order_items(order_id,item_type,description,qty,unit_price,unit_cost,line_total)
      values(p_order_id,'labor',trim(jsonb_extract_path_text(v_item,'description')),v_qty,v_price,0,v_line);
    end if;
  end loop;

  v_total:=v_parts+v_labor;
  update public.emporio_service_orders
  set parts_total=v_parts,labor_total=v_labor,total=v_total,updated_at=now()
  where id=p_order_id;

  return jsonb_build_object('order_id',p_order_id,'parts_total',v_parts,'labor_total',v_labor,'total',v_total);
end;
$$;

grant execute on function public.emporio_update_service_order_items(bigint,jsonb) to authenticated;
