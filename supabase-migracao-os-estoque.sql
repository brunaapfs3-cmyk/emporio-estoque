-- Empório Bikes e Motos - ciclo seguro de estoque da O.S.
-- Aplicar no SQL Editor do projeto Supabase antes de usar a nova regra de O.S.
-- Se a coluna ainda não existia, as O.S. antigas já haviam baixado as peças pela rotina anterior.
-- Novas O.S. começam sem baixa e só baixam ao concluir/entregar.
alter table public.emporio_service_orders
 add column if not exists stock_deducted boolean not null default true;
alter table public.emporio_service_orders
 alter column stock_deducted set default false;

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
