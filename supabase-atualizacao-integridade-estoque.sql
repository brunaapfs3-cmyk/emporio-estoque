-- EMPÓRIO BIKES E MOTOS — atualização segura de estoque, O.S. e inventário
-- Execute este arquivo uma única vez no SQL Editor do Supabase.
-- Reexecutável: não apaga produtos, vendas, compras, O.S. ou movimentações.

-- Mantém saldo negativo permitido. Registros antigos são considerados já baixados
-- apenas se a coluna ainda não existia; novos registros começam sem baixa.
alter table public.emporio_service_orders
  add column if not exists stock_deducted boolean not null default true;
alter table public.emporio_service_orders
  alter column stock_deducted set default false;

-- Remove eventual bloqueio de estoque negativo instalado por versão anterior.
drop trigger if exists emporio_products_prevent_negative_stock on public.emporio_products;
drop function if exists public.emporio_prevent_negative_stock();

-- Função de criação: peças só baixam quando a O.S. for concluída/entregue.
create or replace function public.emporio_create_service_order(
 p_customer_id bigint,
 p_vehicle_make text,
 p_vehicle_model text,
 p_vehicle_plate text,
 p_vehicle_year text,
 p_odometer_km numeric,
 p_complaint text,
 p_diagnosis text,
 p_labor_total numeric,
 p_items jsonb
) returns bigint
language plpgsql security invoker set search_path=public
as $$
declare
 v_id bigint; v_number bigint; v_item jsonb; v_product public.emporio_products;
 v_qty numeric(14,3); v_price numeric(14,2); v_line numeric(14,2);
 v_parts numeric(14,2):=0; v_total numeric(14,2);
begin
 if not public.emporio_is_member() then raise exception 'Acesso não autorizado.'; end if;
 if p_customer_id is null or not exists(select 1 from public.emporio_customers where id=p_customer_id and active=true) then raise exception 'Selecione um cliente cadastrado.'; end if;
 if coalesce(p_labor_total,0) not between 0 and 999999999999 or coalesce(p_odometer_km,0) not between 0 and 999999999999999 then raise exception 'Valor ou quilometragem inválidos.'; end if;
 if p_items is not null and jsonb_typeof(p_items)='array' then
  for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_price:=jsonb_extract_path_text(v_item,'unit_price')::numeric;
   if v_qty not between 0.0001 and 99999999999 or v_price not between 0 and 999999999999 then raise exception 'Quantidade ou preço inválido na peça.'; end if;
   select * into v_product from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true;
   if not found then raise exception 'Peça não encontrada.'; end if;
   v_parts:=v_parts+round(v_qty*v_price,2);
  end loop;
 end if;
 v_total:=coalesce(p_labor_total,0)+v_parts;
 insert into public.emporio_service_orders(customer_id,vehicle_make,vehicle_model,vehicle_plate,vehicle_year,odometer_km,complaint,diagnosis,labor_total,parts_total,total,created_by,stock_deducted)
 values(p_customer_id,p_vehicle_make,p_vehicle_model,p_vehicle_plate,p_vehicle_year,p_odometer_km,p_complaint,p_diagnosis,coalesce(p_labor_total,0),v_parts,v_total,auth.uid(),false)
 returning id,order_number into v_id,v_number;
 if p_items is not null and jsonb_typeof(p_items)='array' then
  for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_price:=jsonb_extract_path_text(v_item,'unit_price')::numeric;
   select * into v_product from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true;
   v_line:=round(v_qty*v_price,2);
   insert into public.emporio_service_order_items(order_id,product_id,item_type,description,qty,unit_price,unit_cost,line_total)
   values(v_id,v_product.id,'part',v_product.name,v_qty,v_price,v_product.cost,v_line);
  end loop;
 end if;
 if coalesce(p_labor_total,0)>0 then
  insert into public.emporio_service_order_items(order_id,item_type,description,qty,unit_price,unit_cost,line_total)
  values(v_id,'labor','Mão de obra',1,p_labor_total,0,p_labor_total);
 end if;
 return v_id;
end;
$$;
grant execute on function public.emporio_create_service_order(bigint,text,text,text,text,numeric,text,text,numeric,jsonb) to authenticated;

-- Status: baixa na conclusão/entrega; devolve ao cancelar quando já houve baixa.
create or replace function public.emporio_set_service_order_status(p_order_id bigint,p_status text)
returns void
language plpgsql security invoker set search_path=public
as $$
declare
 v_order public.emporio_service_orders;
 v_item record;
 v_product public.emporio_products;
 v_after numeric(14,3);
begin
 if not public.emporio_is_member() then raise exception 'Acesso não autorizado.'; end if;
 if p_status not in ('open','in_progress','waiting_parts','completed','delivered','cancelled') then raise exception 'Situação inválida.'; end if;
 select * into v_order from public.emporio_service_orders where id=p_order_id for update;
 if not found then raise exception 'Ordem de serviço não encontrada.'; end if;
 if v_order.status in ('completed','delivered') and p_status='cancelled' then raise exception 'Uma O.S. concluída ou entregue não pode ser cancelada por esta ação.'; end if;
 if v_order.status='cancelled' and p_status<>'cancelled' then raise exception 'Uma O.S. cancelada não pode ser reaberta.'; end if;

 -- Baixa peças somente ao concluir/entregar, uma única vez.
 if p_status in ('completed','delivered') and not v_order.stock_deducted then
  for v_item in
   select product_id,description,qty
   from public.emporio_service_order_items
   where order_id=p_order_id and item_type='part' and product_id is not null
   order by product_id
  loop
   select * into v_product from public.emporio_products where id=v_item.product_id and active=true for update;
   if not found then raise exception 'Produto da O.S. não encontrado: %',v_item.description; end if;
   v_after:=v_product.stock-v_item.qty;
   update public.emporio_products set stock=v_after,updated_at=now() where id=v_product.id;
   insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
   values(v_product.id,'out',v_item.qty,v_product.stock,v_after,'Uso em O.S.','OS '||v_order.order_number,auth.uid());
  end loop;
  update public.emporio_service_orders set stock_deducted=true where id=p_order_id;
 end if;

 -- Se uma O.S. ainda não concluída já tiver tido baixa manual/legada, devolver as peças ao cancelar.
 if p_status='cancelled' and v_order.stock_deducted then
  for v_item in
   select product_id,description,qty
   from public.emporio_service_order_items
   where order_id=p_order_id and item_type='part' and product_id is not null
   order by product_id
  loop
   select * into v_product from public.emporio_products where id=v_item.product_id for update;
   if not found then raise exception 'Produto da O.S. não encontrado para estorno: %',v_item.description; end if;
   v_after:=v_product.stock+v_item.qty;
   update public.emporio_products set stock=v_after,updated_at=now() where id=v_product.id;
   insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
   values(v_product.id,'in',v_item.qty,v_product.stock,v_after,'Estorno por cancelamento de O.S.','CANCELAMENTO OS '||v_order.order_number,auth.uid());
  end loop;
  update public.emporio_service_orders set stock_deducted=false where id=p_order_id;
 end if;

 update public.emporio_service_orders set status=p_status,updated_at=now() where id=p_order_id;
end;
$$;
grant execute on function public.emporio_set_service_order_status(bigint,text) to authenticated;

-- Inventário físico, histórico de contagens e custo médio ponderado.
-- EMPORIO BIKES E MOTOS — Proteção de estoque e inventário físico
-- Execute uma única vez no SQL Editor do Supabase.
begin;

-- O Empório permite estoque negativo, conforme a regra operacional definida.
-- Remove eventual trava instalada por versão anterior.
drop trigger if exists emporio_products_prevent_negative_stock on public.emporio_products;
drop function if exists public.emporio_prevent_negative_stock();

-- Registro permanente das contagens físicas, diferenças e responsáveis.
create table if not exists public.emporio_inventory_counts (
  id bigint generated by default as identity primary key,
  product_id bigint not null references public.emporio_products(id),
  system_stock numeric(14,3) not null,
  counted_stock numeric(14,3) not null check (counted_stock >= 0),
  difference numeric(14,3) not null,
  note text,
  counted_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists emporio_inventory_counts_product_date_idx
on public.emporio_inventory_counts(product_id, created_at desc);

alter table public.emporio_inventory_counts enable row level security;
drop policy if exists "emporio members read inventory counts" on public.emporio_inventory_counts;
create policy "emporio members read inventory counts"
on public.emporio_inventory_counts for select to authenticated
using (public.emporio_is_member());
drop policy if exists "emporio members insert inventory counts" on public.emporio_inventory_counts;
create policy "emporio members insert inventory counts"
on public.emporio_inventory_counts for insert to authenticated
with check (public.emporio_is_member() and counted_by = auth.uid());
grant select, insert on public.emporio_inventory_counts to authenticated;
grant usage, select on sequence public.emporio_inventory_counts_id_seq to authenticated;

-- Contagem e ajuste são uma única transação: ou registra tudo, ou nada.
create or replace function public.emporio_inventory_count(
  p_product_id bigint,
  p_counted_stock numeric,
  p_note text default null
) returns public.emporio_inventory_counts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_product public.emporio_products;
  v_entry public.emporio_inventory_counts;
  v_difference numeric(14,3);
begin
  if not public.emporio_is_member() then
    raise exception 'Acesso não autorizado.';
  end if;
  if p_counted_stock is null or p_counted_stock < 0 or p_counted_stock > 99999999999 then
    raise exception 'Informe uma quantidade contada válida.';
  end if;

  select * into v_product
  from public.emporio_products
  where id = p_product_id and active = true
  for update;

  if not found then
    raise exception 'Produto não encontrado ou inativo.';
  end if;

  v_difference := round(p_counted_stock - v_product.stock, 3);

  insert into public.emporio_inventory_counts
    (product_id, system_stock, counted_stock, difference, note, counted_by)
  values
    (v_product.id, v_product.stock, p_counted_stock, v_difference,
     nullif(trim(p_note), ''), auth.uid())
  returning * into v_entry;

  if v_difference <> 0 then
    update public.emporio_products
    set stock = p_counted_stock, updated_at = now()
    where id = v_product.id;

    insert into public.emporio_movements
      (product_id, movement_type, qty, stock_before, stock_after,
       reason, note, reference, created_by)
    values
      (v_product.id, 'adjust', abs(v_difference), v_product.stock,
       p_counted_stock, 'Inventário físico',
       nullif(trim(p_note), ''), 'INVENTARIO ' || v_entry.id, auth.uid());
  end if;

  return v_entry;
end;
$$;

grant execute on function public.emporio_inventory_count(bigint,numeric,text) to authenticated;

commit;


-- Corrige o custo médio ponderado. O desconto global da compra é rateado
-- proporcionalmente no custo efetivo de cada item, sem alterar os valores brutos da NF.
create or replace function public.emporio_finalize_purchase(
 p_supplier_id bigint,
 p_discount numeric,
 p_items jsonb,
 p_payments jsonb,
 p_invoice_number text default null,
 p_notes text default null
) returns bigint
language plpgsql security invoker set search_path=public
as $$
declare
 v_id bigint; v_number bigint; v_subtotal numeric(14,2):=0; v_total numeric(14,2); v_paid numeric(14,2):=0;
 v_item jsonb; v_payment jsonb; v_product public.emporio_products;
 v_qty numeric(14,3); v_cost numeric(14,2); v_effective_cost numeric(14,4);
 v_line numeric(14,2); v_after numeric(14,3); v_new_cost numeric(14,2);
begin
 if not public.emporio_is_member() then raise exception 'Acesso não autorizado.'; end if;
 if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then raise exception 'Adicione ao menos um item.'; end if;
 if p_discount is null or p_discount not between 0 and 999999999999 then raise exception 'Desconto inválido.'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
  v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_cost:=jsonb_extract_path_text(v_item,'unit_cost')::numeric;
  if v_qty not between 0.0001 and 99999999999 or v_cost not between 0 and 999999999999 then raise exception 'Quantidade ou custo inválido.'; end if;
  if not exists(select 1 from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true) then raise exception 'Produto não encontrado.'; end if;
  v_subtotal:=v_subtotal+round(v_qty*v_cost,2);
 end loop;
 v_total:=v_subtotal-p_discount;
 if v_total not between 0 and 999999999999 then raise exception 'Desconto maior que o subtotal.'; end if;
 if p_payments is not null and jsonb_typeof(p_payments)='array' then
  for v_payment in select * from jsonb_array_elements(p_payments) loop
   if jsonb_extract_path_text(v_payment,'method') not in ('dinheiro','pix','debito','credito','transferencia','crediario','outro') then raise exception 'Forma de pagamento inválida.'; end if;
   if jsonb_extract_path_text(v_payment,'amount')::numeric not between 0.0001 and 999999999999 then raise exception 'Valor pago inválido.'; end if;
   v_paid:=v_paid+jsonb_extract_path_text(v_payment,'amount')::numeric;
  end loop;
 end if;
 if v_paid not between 0 and v_total then raise exception 'Os pagamentos ultrapassam o total da compra.'; end if;
 insert into public.emporio_purchases(supplier_id,subtotal,discount,total,amount_paid,status,invoice_number,notes,created_by)
 values(p_supplier_id,v_subtotal,p_discount,v_total,v_paid,case when v_paid=v_total then 'paid' when v_paid>0 then 'partial' else 'open' end,p_invoice_number,p_notes,auth.uid())
 returning id,purchase_number into v_id,v_number;
 for v_item in select * from jsonb_array_elements(p_items) loop
  v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_cost:=jsonb_extract_path_text(v_item,'unit_cost')::numeric;
  select * into v_product from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true for update;
  v_after:=v_product.stock+v_qty;
  v_effective_cost:=case when v_subtotal>0 then v_cost*(v_total/v_subtotal) else 0 end;
  if v_product.stock>0 then
   v_new_cost:=round(((v_product.stock*v_product.cost)+(v_qty*v_effective_cost))/v_after,2);
  else
   v_new_cost:=round(v_effective_cost,2);
  end if;
  v_line:=round(v_qty*v_cost,2);
  insert into public.emporio_purchase_items(purchase_id,product_id,qty,unit_cost,line_total) values(v_id,v_product.id,v_qty,v_cost,v_line);
  update public.emporio_products set stock=v_after,cost=v_new_cost,updated_at=now() where id=v_product.id;
  insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
  values(v_product.id,'in',v_qty,v_product.stock,v_after,'Compra','COMPRA '||v_number,auth.uid());
 end loop;
 if p_payments is not null and jsonb_typeof(p_payments)='array' then
  for v_payment in select * from jsonb_array_elements(p_payments) loop
   insert into public.emporio_purchase_payments(purchase_id,method,amount,note) values(v_id,jsonb_extract_path_text(v_payment,'method'),jsonb_extract_path_text(v_payment,'amount')::numeric,jsonb_extract_path_text(v_payment,'note'));
  end loop;
 end if;
 return v_id;
end;
$$;
grant execute on function public.emporio_finalize_purchase(bigint,numeric,jsonb,jsonb,text,text) to authenticated;


-- Edição de itens: altera saldo somente quando a O.S. já teve baixa.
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


-- Exclusão de O.S. sem recebimentos: estorna somente se já houve baixa.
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

