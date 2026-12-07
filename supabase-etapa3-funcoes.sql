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
 v_qty numeric(14,3); v_cost numeric(14,2); v_line numeric(14,2); v_after numeric(14,3); v_new_cost numeric(14,2);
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
 values(p_supplier_id,v_subtotal,p_discount,v_total,v_paid,case when v_paid=v_total then 'paid' when v_paid not between 0 and 0 then 'partial' else 'open' end,p_invoice_number,p_notes,auth.uid())
 returning id,purchase_number into v_id,v_number;
 for v_item in select * from jsonb_array_elements(p_items) loop
  v_qty:=jsonb_extract_path_text(v_item,'qty')::numeric; v_cost:=jsonb_extract_path_text(v_item,'unit_cost')::numeric;
  select * into v_product from public.emporio_products where id=jsonb_extract_path_text(v_item,'product_id')::bigint and active=true for update;
  v_after:=v_product.stock+v_qty;
  if v_product.stock not between -999999999999 and 0 and v_after not between -999999999999 and 0 then v_new_cost:=round(((v_product.stock*v_product.cost)+(v_qty*v_cost))/v_after,2); else v_new_cost:=v_cost; end if;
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
