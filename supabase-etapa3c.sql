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
 insert into public.emporio_service_orders(customer_id,vehicle_make,vehicle_model,vehicle_plate,vehicle_year,odometer_km,complaint,diagnosis,labor_total,parts_total,total,created_by)
 values(p_customer_id,p_vehicle_make,p_vehicle_model,p_vehicle_plate,p_vehicle_year,p_odometer_km,p_complaint,p_diagnosis,coalesce(p_labor_total,0),v_parts,v_total,auth.uid())
 returning id,order_number into v_id,v_number;
 if p_items is not null and jsonb_typeof(p_items)='array' then
  for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_price:=jsonb_extract_path_text(v_item,'unit_price')::numeric;
   select * into v_product from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true for update;
   v_line:=round(v_qty*v_price,2);
   insert into public.emporio_service_order_items(order_id,product_id,item_type,description,qty,unit_price,unit_cost,line_total)
   values(v_id,v_product.id,'part',v_product.name,v_qty,v_price,v_product.cost,v_line);
   update public.emporio_products set stock=stock-v_qty,updated_at=now() where id=v_product.id;
   insert into public.emporio_movements(product_id,movement_type,qty,stock_before,stock_after,reason,reference,created_by)
   values(v_product.id,'out',v_qty,v_product.stock,v_product.stock-v_qty,'Uso em O.S.','OS '||v_number,auth.uid());
  end loop;
 end if;
 if coalesce(p_labor_total,0) not between 0 and 0 then
  insert into public.emporio_service_order_items(order_id,item_type,description,qty,unit_price,unit_cost,line_total)
  values(v_id,'labor','Mão de obra',1,p_labor_total,0,p_labor_total);
 end if;
 return v_id;
end;
$$;
grant execute on function public.emporio_create_service_order(bigint,text,text,text,text,numeric,text,text,numeric,jsonb) to authenticated;
