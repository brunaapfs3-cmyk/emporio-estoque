const sb = window.supabaseClient;
const $ = id => document.getElementById(id);
let editingProductId=null, editingContact={customer:null,supplier:null};
let selectedProductPhoto=null, editingProductImageUrl=null, html5BarcodeScanner=null, productBarcodeScanner=null;
let recorder=null,recordedBlob=null,recordStream=null,reportRole='member';
let currentUser = null, customerVehiclesCache = [], selectedCustomerVehicleId = null, productsCache = [], inactiveProductsCache = [], movementsCache = [], customersCache = [], suppliersCache = [], salesCache = [], saleCart = [], purchasesCache = [], ordersCache = [], purchaseCart = [], osCart = [];
let barcodeStream=null, barcodeScanActive=false, barcodeDetector=null, barcodeVideo=null, barcodeFrame=null, barcodeBusy=false;
let cashSalesPayments=[],cashPurchasePayments=[],cashOsPayments=[],cashMovements=[],cashCurrentDate='';
let osServices=[];
const brl = n => Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const qty = n => Number(n||0).toLocaleString('pt-BR',{maximumFractionDigits:3});
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function message(text, bad=false){const el=$('message');el.textContent=text;el.className=bad?'notice error':'notice';el.hidden=false;}
function hideMessage(){$('message').hidden=true;}
function showApp(on){$('login').hidden=on;$('application').hidden=!on;}
async function authState(){
 const {data:{session}}=await sb.auth.getSession();
 if(session){currentUser=session.user;await loadApp();}
 else{currentUser=null;showApp(false);}
}
async function signIn(e){e.preventDefault();hideMessage();const email=$('email').value.trim().toLowerCase(),password=$('password').value;
 const {error}=await sb.auth.signInWithPassword({email,password});
 if(error){message('Não foi possível entrar: '+error.message,true);return;}
 await authState();
}
async function signUp(){hideMessage();const email=$('email').value.trim().toLowerCase(),password=$('password').value;
 if(!email||password.length<8){message('Informe seu e-mail autorizado e uma senha com pelo menos 8 caracteres.',true);return;}
 const {data,error}=await sb.auth.signUp({email,password});
 if(error){message('Não foi possível criar o acesso: '+error.message,true);return;}
 if(data.session){await authState();}else{message('Cadastro iniciado. Confira seu e-mail para confirmar a conta e depois entre no sistema.');}
}
async function resetPassword(){const email=$('email').value.trim().toLowerCase();if(!email){message('Digite seu e-mail primeiro.',true);return;}
 const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
 if(error)message('Erro ao enviar recuperação: '+error.message,true);else message('Se o e-mail estiver cadastrado, você receberá o link de recuperação.');
}
async function signOut(){await sb.auth.signOut();currentUser=null;showApp(false);}
async function saveNewPassword(){
 const password=$('newPassword').value;
 if(password.length<8){message('A nova senha precisa ter pelo menos 8 caracteres.',true);return;}
 const {error}=await sb.auth.updateUser({password});
 if(error){message('Não foi possível alterar a senha: '+error.message,true);return;}
 $('recoveryBox').hidden=true;$('loginForm').hidden=false;$('newPassword').value='';
 message('Senha atualizada. Entre com sua nova senha.');
}
async function loadApp(){
 showApp(true);$('userEmail').textContent=currentUser.email||'Usuário';hideMessage();
 const {data:member,error:memberErr}=await sb.from('emporio_members').select('display_name,role,active').eq('email',currentUser.email.toLowerCase()).maybeSingle();
 if(memberErr||!member||!member.active){message('Este e-mail não está autorizado no Empório. Fale com a administradora.',true);await sb.auth.signOut();showApp(false);return;}
 $('userName').textContent=member.display_name;
 $('userRole').textContent=member.role==='admin'?'Administradora':'Operador';reportRole=member.role; $('adminReports').hidden=member.role!=='admin'; $('reportDate').value=new Date().toLocaleDateString('en-CA'); await loadDailyReports();
 await refresh();
 await loadBusinessData();}
async function refresh(){
 const [p,m]=await Promise.all([
  sb.from('emporio_products').select('*').order('name'),
  sb.from('emporio_movements').select('id,product_id,movement_type,qty,stock_before,stock_after,reason,note,reference,created_at').order('created_at',{ascending:false}).limit(1000)
 ]);
 if(p.error){message('Erro ao carregar produtos: '+p.error.message,true);return;}
 if(m.error){message('Erro ao carregar movimentações: '+m.error.message,true);return;}
 productsCache=(p.data||[]).filter(x=>x.active!==false);inactiveProductsCache=(p.data||[]).filter(x=>x.active===false);movementsCache=m.data||[];render();renderInventory();$('saleProduct').innerHTML=productsCache.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' (saldo '+qty(p.stock)+')</option>').join('');$('purchaseProduct').innerHTML=$('saleProduct').innerHTML;$('osProduct').innerHTML=$('saleProduct').innerHTML;
}

async function loadBusinessData(){
 const [c,s,v,o]=await Promise.all([
  sb.from('emporio_customers').select('*').eq('active',true).order('name'),
  sb.from('emporio_suppliers').select('*').eq('active',true).order('name'),
  sb.from('emporio_sales').select('id,sale_number,total,amount_paid,status,created_at,customer_id').order('created_at',{ascending:false}).limit(30),
  sb.from('emporio_service_orders').select('id,order_number,total,status,created_at,customer_id,vehicle_make,vehicle_model,vehicle_year,vehicle_plate,odometer_km,complaint,diagnosis,labor_total,parts_total').order('created_at',{ascending:false}).limit(30)
 ]);
 let p=await sb.from('emporio_purchases').select('id,purchase_number,total,amount_paid,status,created_at,invoice_pdf_path').order('created_at',{ascending:false}).limit(30);
 if(p.error && (p.error.code==='42703'||String(p.error.message).includes('invoice_pdf_path'))) p=await sb.from('emporio_purchases').select('id,purchase_number,total,amount_paid,status,created_at').order('created_at',{ascending:false}).limit(30);
 const failed=[c,s,v,o,p].find(x=>x.error);if(failed){message('Erro ao carregar dados comerciais: '+failed.error.message,true);return;}
 customersCache=c.data||[];suppliersCache=s.data||[];salesCache=v.data||[];purchasesCache=p.data||[];ordersCache=o.data||[];renderBusinessData();if($('cashDate')?.value)await loadCashbox();
}
function normalizeSearch(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}
function digitsOnly(value){return String(value||'').replace(/\D/g,'');}
function findCustomerDuplicate(payload,ignoreId=null){
 const doc=digitsOnly(payload.document),phone=digitsOnly(payload.phone),name=normalizeSearch(payload.name);
 return customersCache.find(c=>String(c.id)!==String(ignoreId)&&(
  (doc&&digitsOnly(c.document)===doc)||
  (phone&&digitsOnly(c.phone)===phone&&normalizeSearch(c.name)===name)||
  (!doc&&!phone&&normalizeSearch(c.name)===name)
 ));
}
function renderBusinessData(){
 const cq=normalizeSearch($('customerSearch')?.value), sq=normalizeSearch($('supplierSearch')?.value), vq=normalizeSearch($('salesSearch')?.value);
 const customerMatches=customersCache.filter(x=>normalizeSearch([x.name,x.phone,x.document,x.email,x.address,x.notes].join(' ')).includes(cq)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));
 $('customerList').innerHTML=customerMatches.map(x=>'<div class="line"><span><b>'+esc(x.name)+'</b><small>'+[x.phone,x.document,x.email,x.address].filter(Boolean).map(esc).join(' • ')+'</small></span><span class="actions"><button type="button" class="mini" data-edit-contact="customer:'+x.id+'">Editar</button><button type="button" class="mini light" data-share-contact="'+x.id+'">WhatsApp</button></span></div>').join('')||'<p class="muted">'+(cq?'Nenhum cliente encontrado.':'Nenhum cliente cadastrado.')+'</p>';
 $('supplierList').innerHTML=suppliersCache.filter(x=>(x.name+' '+(x.phone||'')+' '+(x.document||'')).toLowerCase().includes(sq)).map(x=>'<div class="line"><span><b>'+esc(x.name)+'</b><small>'+esc(x.phone||'')+' • '+esc(x.document||'')+'</small></span><button type="button" class="mini" data-edit-contact="supplier:'+x.id+'">Editar</button></div>').join('')||'<p class="muted">Nenhum fornecedor cadastrado.</p>';
 $('customerList').querySelectorAll('[data-edit-contact]').forEach(b=>b.addEventListener('click',()=>editContact('customer',Number(b.dataset.editContact.split(':')[1]))));
 $('supplierList').querySelectorAll('[data-edit-contact]').forEach(b=>b.addEventListener('click',()=>editContact('supplier',Number(b.dataset.editContact.split(':')[1]))));
 $('customerList').querySelectorAll('[data-share-contact]').forEach(b=>b.addEventListener('click',()=>{const c=customersCache.find(x=>x.id===Number(b.dataset.shareContact));const phone=String(c?.phone||'').replace(/\D/g,'');if(!phone){message('Este cliente não tem telefone cadastrado.',true);return;}const msg='Cadastro do cliente - Empório Bikes e Motos\\nNome: '+c.name+'\\nTelefone: '+(c.phone||'')+'\\nCPF/CNPJ: '+(c.document||'')+'\\nE-mail: '+(c.email||'')+'\\nEndereço: '+(c.address||'');window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg),'_blank');}));
 $('saleCustomer').innerHTML='<option value="">Venda sem cadastro de cliente</option>'+customersCache.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
 $('purchaseSupplier').innerHTML='<option value="">Sem fornecedor vinculado</option>'+suppliersCache.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
 $('osCustomer').innerHTML='<option value="">Selecione o cliente</option>'+customersCache.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
 $('purchasesList').innerHTML=purchasesCache.map(x=>'<div class="line"><span><b>Compra #'+x.purchase_number+'</b><small>'+new Date(x.created_at).toLocaleString('pt-BR')+' • '+(x.status==='paid'?'Paga':x.status==='partial'?'Parcial':'Em aberto')+(x.invoice_pdf_path?' • <a href="#" data-pdf-path="'+esc(x.invoice_pdf_path)+'">Abrir anexo NF-e</a>':'')+'</small></span><b>'+brl(x.total)+'</b></div>').join('')||'<p class="muted">Nenhuma compra registrada.</p>';
 $('purchasesList').querySelectorAll('[data-pdf-path]').forEach(a=>a.addEventListener('click',async e=>{e.preventDefault();const {data,error}=await sb.storage.from('emporio-notas').createSignedUrl(a.dataset.pdfPath,300);if(error){message('Não foi possível abrir o anexo: '+error.message,true);return;}window.open(data.signedUrl,'_blank','noopener');}));
 $('serviceOrdersList').innerHTML=ordersCache.map(x=>'<div class="line"><span><b>O.S. #'+x.order_number+' • '+esc(x.vehicle_model||'Veículo')+'</b><small>'+esc(x.vehicle_plate||'Sem placa')+' • '+qty(x.odometer_km)+' km • '+esc(({open:'Aberta',in_progress:'Em andamento',waiting_parts:'Aguardando peça',completed:'Concluída',delivered:'Entregue',cancelled:'Cancelada'})[x.status]||x.status)+'</small></span><span><b>'+brl(x.total)+'</b> <button type="button" class="mini" data-open-os="'+x.id+'">Abrir</button></span></div>').join('')||'<p class="muted">Nenhuma O.S. registrada.</p>'; $('serviceOrdersList').querySelectorAll('[data-open-os]').forEach(b=>b.addEventListener('click',()=>openServiceOrder(Number(b.dataset.openOs))));
 $('salesList').innerHTML=salesCache.filter(x=>(String(x.sale_number)+' '+new Date(x.created_at).toLocaleDateString('pt-BR')+' '+(customersCache.find(c=>c.id===x.customer_id)?.name||'')).toLowerCase().includes(vq)).map(x=>'<div class="line"><span><b>Venda #'+x.sale_number+'</b><small>'+new Date(x.created_at).toLocaleString('pt-BR')+' • '+(x.status==='paid'?'Paga':x.status==='partial'?'Parcial':'Em aberto')+'</small></span><b>'+brl(x.total)+'</b></div>').join('')||'<p class="muted">Nenhuma venda registrada.</p>';
}

async function loadCustomerVehicles(customerId, preferredId=null){
 const select=$('osVehicleSelect');
 if(!select)return;
 selectedCustomerVehicleId=null;
 $('osMake').value='';$('osModel').value='';$('osPlate').value='';$('osYear').value='';
 if(!customerId){select.innerHTML='<option value="">Selecione primeiro o cliente</option>';select.disabled=true;return;}
 select.disabled=true;select.innerHTML='<option value="">Carregando veículos...</option>';
 const {data,error}=await sb.from('emporio_customer_vehicles').select('id,customer_id,make,model,plate,year').eq('customer_id',Number(customerId)).eq('active',true).order('created_at',{ascending:false});
 if(error){select.innerHTML='<option value="">Não foi possível carregar veículos</option>';message('Erro ao carregar veículos: '+error.message,true);return;}
 customerVehiclesCache=data||[];
 const customer=customersCache.find(c=>c.id===Number(customerId));
 const wanted=preferredId||customer?.last_vehicle_id||null;
 select.innerHTML='<option value="">Escolha um veículo cadastrado ou preencha os dados abaixo</option>'+customerVehiclesCache.map(v=>'<option value="'+v.id+'">'+esc([v.make,v.model,v.plate].filter(Boolean).join(' • ')||'Veículo sem identificação')+'</option>').join('');
 select.disabled=false;
 const chosen=customerVehiclesCache.find(v=>String(v.id)===String(wanted))|| (customerVehiclesCache.length===1?customerVehiclesCache[0]:null);
 if(chosen){select.value=String(chosen.id);applyCustomerVehicle(chosen,false);}
 else if(customerVehiclesCache.length>1){message('Cliente com mais de um veículo. Escolha o veículo desta O.S.');}
}
function applyCustomerVehicle(vehicle,save=true){
 if(!vehicle)return;
 selectedCustomerVehicleId=Number(vehicle.id);
 $('osMake').value=vehicle.make||'';$('osModel').value=vehicle.model||'';$('osPlate').value=vehicle.plate||'';$('osYear').value=vehicle.year||'';
 if(save)rememberCustomerVehicle(vehicle.customer_id,vehicle.id);
}
async function rememberCustomerVehicle(customerId,vehicleId){
 const {error}=await sb.from('emporio_customers').update({last_vehicle_id:Number(vehicleId)}).eq('id',Number(customerId));
 if(error){message('Veículo selecionado, mas não foi possível salvar a preferência: '+error.message,true);return;}
 const c=customersCache.find(x=>x.id===Number(customerId));if(c)c.last_vehicle_id=Number(vehicleId);
}
async function saveCurrentVehicle(){
 const customerId=Number($('osCustomer').value);
 if(!customerId){message('Selecione o cliente antes de cadastrar o veículo.',true);return;}
 const make=$('osMake').value.trim(),model=$('osModel').value.trim(),plate=$('osPlate').value.trim().toUpperCase(),year=$('osYear').value.trim();
 if(!make&&!model&&!plate){message('Informe pelo menos modelo, marca ou placa.',true);return;}
 let existing=customerVehiclesCache.find(v=>(v.plate||'').toUpperCase()===plate&&plate)||(customerVehiclesCache.find(v=>(v.make||'').toLowerCase()===make.toLowerCase()&&(v.model||'').toLowerCase()===model.toLowerCase()&&make&&model));
 let result;
 if(existing){
  const {data,error}=await sb.from('emporio_customer_vehicles').update({make:make||null,model:model||null,plate:plate||null,year:year||null}).eq('id',existing.id).select('id,customer_id,make,model,plate,year').single();
  if(error){message('Não foi possível atualizar o veículo: '+error.message,true);return;}result=data;
 }else{
  const {data,error}=await sb.from('emporio_customer_vehicles').insert({customer_id:customerId,make:make||null,model:model||null,plate:plate||null,year:year||null}).select('id,customer_id,make,model,plate,year').single();
  if(error){message('Não foi possível cadastrar o veículo: '+error.message,true);return;}result=data;
 }
 await loadCustomerVehicles(customerId,result.id);
 await rememberCustomerVehicle(customerId,result.id);
 message('Veículo salvo no cadastro do cliente e definido como o último selecionado.');
}

function fillCustomerAddress(address){
 const fields={Zip:'',Street:'',Number:'',Complement:'',District:'',City:'',State:'',Reference:''};
 const labels={Zip:'CEP',Street:'Rua',Number:'Número',Complement:'Complemento',District:'Bairro',City:'Cidade',State:'UF',Reference:'Referência'};
 const raw=String(address||'');let parsed=false;
 for(const part of raw.split(' • ')){const match=part.match(/^(CEP|Rua|Número|Complemento|Bairro|Cidade|UF|Referência):\s*(.*)$/i);if(match){const key=Object.keys(labels).find(k=>labels[k].toLowerCase()===match[1].toLowerCase());if(key){fields[key]=match[2];parsed=true;}}}
 if(!parsed&&raw)fields.Street=raw;
 for(const key of Object.keys(fields))$('cAddress'+key).value=fields[key];
}
let cepLookupBusy=false;
function formatCustomerCep(value){const d=digitsOnly(value).slice(0,8);return d.length>5?d.slice(0,5)+'-'+d.slice(5):d;}
async function lookupCustomerCep(){
 const input=$('cAddressZip'),status=$('cAddressCepStatus'),button=$('lookupCustomerCep');
 const cep=digitsOnly(input.value);
 input.value=formatCustomerCep(input.value);
 if(!cep){status.textContent='';return;}
 if(cep.length!==8){status.textContent='Digite os 8 números do CEP.';return;}
 if(cepLookupBusy)return;
 cepLookupBusy=true;button.disabled=true;status.textContent='Consultando CEP...';
 try{
  const response=await fetch('https://viacep.com.br/ws/'+cep+'/json/');
  if(!response.ok)throw new Error('Serviço de CEP indisponível.');
  const data=await response.json();
  if(data.erro){status.textContent='CEP não encontrado. Confira os números ou preencha manualmente.';return;}
  const fill=(id,value)=>{const field=$(id);if(value&&!field.value.trim())field.value=value;};
  fill('cAddressStreet',data.logradouro);fill('cAddressDistrict',data.bairro);
  fill('cAddressCity',data.localidade);fill('cAddressState',data.uf);
  status.textContent='Endereço localizado. Confira número e complemento.';
 }catch(error){status.textContent='Não foi possível consultar agora. Você pode preencher o endereço manualmente.';}
 finally{cepLookupBusy=false;button.disabled=false;}
}
function buildCustomerAddress(){
 const fields=[['CEP',$('cAddressZip').value],['Rua',$('cAddressStreet').value],['Número',$('cAddressNumber').value],['Complemento',$('cAddressComplement').value],['Bairro',$('cAddressDistrict').value],['Cidade',$('cAddressCity').value],['UF',$('cAddressState').value],['Referência',$('cAddressReference').value]];
 return fields.filter(([,value])=>String(value||'').trim()).map(([label,value])=>label+': '+String(value).trim()).join(' • ')||null;
}
function editContact(kind,id){const customer=kind==='customer',prefix=customer?'c':'s',record=(customer?customersCache:suppliersCache).find(x=>x.id===id);if(!record)return;editingContact[kind]=id;for(const field of ['Name','Phone','Document','Email','Notes'])$(prefix+field).value=record[{Name:'name',Phone:'phone',Document:'document',Email:'email',Notes:'notes'}[field]]||'';if(customer)fillCustomerAddress(record.address);else $('sAddress').value=record.address||'';$(kind+'Form').querySelector('button[type=submit]').textContent=customer?'Atualizar cliente':'Atualizar fornecedor';if(customer&&$('cancelCustomerEdit'))$('cancelCustomerEdit').hidden=false;$(prefix+'Name').focus();}
async function saveContact(kind,e){
 e.preventDefault();
 const customer=kind==='customer',prefix=customer?'c':'s',table=customer?'emporio_customers':'emporio_suppliers',form=$(kind+'Form');
 const payload={name:$(prefix+'Name').value.trim().replace(/\s+/g,' '),phone:$(prefix+'Phone').value.trim()||null,document:$(prefix+'Document').value.trim()||null,email:$(prefix+'Email').value.trim()||null,address:customer?buildCustomerAddress():($(prefix+'Address').value.trim()||null),notes:$(prefix+'Notes').value.trim()||null};
 const vehicle=customer?{make:$('cVehicleMake').value.trim(),model:$('cVehicleModel').value.trim(),plate:$('cVehiclePlate').value.trim().toUpperCase(),year:$('cVehicleYear').value.trim()}:null;
 const hasVehicle=vehicle&&Object.values(vehicle).some(Boolean);
 if(!payload.name){message('Informe o nome do cliente.',true);$(prefix+'Name').focus();return;}
 if(payload.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)){message('Confira o endereço de e-mail informado.',true);$(prefix+'Email').focus();return;}
 if(customer){
  const duplicate=findCustomerDuplicate(payload,editingContact.customer);
  if(duplicate){message('Possível cliente duplicado: '+duplicate.name+'. Confira a lista e edite o cadastro existente em vez de criar outro.',true);return;}
  if(hasVehicle&&!vehicle.make&&!vehicle.model&&!vehicle.plate){message('Informe marca, modelo ou placa da moto.',true);return;}
 }
 const submit=form.querySelector('button[type=submit]');submit.disabled=true;const original=submit.textContent;submit.textContent='Salvando...';
 try{
  const query=editingContact[kind]?sb.from(table).update(payload).eq('id',editingContact[kind]).select('id').single():sb.from(table).insert(payload).select('id').single();
  const {data,error}=await query;if(error)throw error;
  if(customer&&hasVehicle){
   let vehicleQuery=sb.from('emporio_customer_vehicles').select('id').eq('customer_id',Number(data.id));
   if(vehicle.plate)vehicleQuery=vehicleQuery.eq('plate',vehicle.plate);
   else vehicleQuery=vehicleQuery.eq('make',vehicle.make||'').eq('model',vehicle.model||'');
   const {data:found,error:findError}=await vehicleQuery.limit(1);
   if(findError)throw findError;
   const vehiclePayload={customer_id:Number(data.id),make:vehicle.make||null,model:vehicle.model||null,plate:vehicle.plate||null,year:vehicle.year||null,active:true};
   let savedVehicle;
   if(found?.length){
    const {data:updated,error:updateError}=await sb.from('emporio_customer_vehicles').update(vehiclePayload).eq('id',found[0].id).select('id').single();
    if(updateError)throw updateError;savedVehicle=updated;
   }else{
    const {data:created,error:createError}=await sb.from('emporio_customer_vehicles').insert(vehiclePayload).select('id').single();
    if(createError)throw createError;savedVehicle=created;
   }
   const {error:lastError}=await sb.from('emporio_customers').update({last_vehicle_id:savedVehicle.id}).eq('id',Number(data.id));
   if(lastError)throw lastError;
  }
  editingContact[kind]=null;form.reset();submit.textContent=customer?'Salvar cliente':'Salvar fornecedor';
  if(customer&&$('cancelCustomerEdit'))$('cancelCustomerEdit').hidden=true;
  await loadBusinessData();message(customer?(hasVehicle?'Cliente e moto salvos com sucesso.':'Cliente salvo com sucesso.'):'Fornecedor salvo com sucesso.');
 }catch(err){message('Não foi possível concluir o cadastro: '+(err?.message||String(err)),true);}
 finally{submit.disabled=false;if(editingContact[kind]!==null)submit.textContent=original;}
}
function cancelContactEdit(kind){
 const customer=kind==='customer';editingContact[kind]=null;$(kind+'Form').reset();
 $(kind+'Form').querySelector('button[type=submit]').textContent=customer?'Salvar cliente':'Salvar fornecedor';
 if(customer&&$('cancelCustomerEdit'))$('cancelCustomerEdit').hidden=true;
}
async function saveCustomerFromOS(){
 const name=$('osNewCustomerName').value.trim();
 if(!name){message('Informe o nome do cliente.',true);$('osNewCustomerName').focus();return;}
 const documentValue=$('osNewCustomerDocument').value.trim();
 const phone=$('osNewCustomerPhone').value.trim();
 const duplicate=customersCache.find(c=>(documentValue&&String(c.document||'').replace(/\D/g,'')===documentValue.replace(/\D/g,''))||(phone&&String(c.phone||'').replace(/\D/g,'')===phone.replace(/\D/g,'')&&String(c.name||'').trim().toLowerCase()===name.toLowerCase()));
 if(duplicate){$('osCustomer').value=String(duplicate.id);$('osNewCustomerBox').hidden=true;await loadCustomerVehicles(duplicate.id);message('Este cliente já está cadastrado. Ele foi selecionado para a O.S.');return;}
 const payload={name,phone:phone||null,document:documentValue||null,email:$('osNewCustomerEmail').value.trim()||null,address:$('osNewCustomerAddress').value.trim()||null,notes:null};
 const button=$('osSaveNewCustomer');button.disabled=true;button.textContent='Salvando...';
 try{
  const {data,error}=await sb.from('emporio_customers').insert(payload).select('*').single();
  if(error)throw error;
  await loadBusinessData();
  $('osCustomer').value=String(data.id);
  $('osNewCustomerBox').hidden=true;
  $('osNewCustomerName').value='';$('osNewCustomerPhone').value='';$('osNewCustomerDocument').value='';$('osNewCustomerEmail').value='';$('osNewCustomerAddress').value='';
  await loadCustomerVehicles(data.id);
  message('Cliente cadastrado no cadastro geral e selecionado nesta O.S.');
 }catch(err){message('Não foi possível cadastrar o cliente: '+(err?.message||String(err)),true);}
 finally{button.disabled=false;button.textContent='Salvar e selecionar cliente';}
}

function updateSaleCart(){
 $('saleCart').innerHTML=saleCart.map((x,i)=>'<div class="cart-row"><span>'+esc(x.name)+' • '+qty(x.qty)+' × '+brl(x.unit_price)+'</span><b>'+brl(x.qty*x.unit_price)+'</b><button type="button" class="mini light" data-remove="'+i+'">×</button></div>').join('')||'<p class="muted">Adicione produtos à venda.</p>';
 $('saleCart').querySelectorAll('[data-remove]').forEach(b=>b.addEventListener('click',()=>{saleCart.splice(Number(b.dataset.remove),1);updateSaleCart();}));
 const subtotal=saleCart.reduce((a,x)=>a+x.qty*x.unit_price,0),discount=Number($('saleDiscount').value||0);
 $('saleTotal').textContent='Total: '+brl(Math.max(0,subtotal-discount));
}
function addSaleItem(){
 const p=productsCache.find(x=>String(x.id)===$('saleProduct').value),q=Number($('saleQty').value),price=Number($('salePrice').value);
 if(!p||q<=0||price<0){message('Selecione produto e informe quantidade e preço válidos.',true);return;}
 const old=saleCart.find(x=>x.product_id===p.id&&x.unit_price===price);if(old)old.qty+=q;else saleCart.push({product_id:p.id,name:p.name,qty:q,unit_price:price});
 updateSaleCart();hideMessage();
}

function consultBarcode(raw){
 const code=String(raw||'').trim();
 if(!code){$('barcodeStatus').textContent='Digite ou bipe um código para consultar.';return;}
 const product=productsCache.find(p=>String(p.code||'').trim().toLowerCase()===code.toLowerCase());
 if(!product){$('barcodeStatus').textContent='Código '+code+' não encontrado no cadastro.';return;}
 $('barcodeStatus').textContent=product.name+' • Preço: '+brl(product.price)+' • Estoque disponível: '+qty(product.stock)+' '+(product.unit||'UN');
 $('barcodeInput').focus();
}
function addSaleByBarcode(raw){
 const code=String(raw||'').trim();
 if(!code)return;
 const product=productsCache.find(p=>String(p.code||'').trim().toLowerCase()===code.toLowerCase());
 if(!product){$('barcodeStatus').textContent='PRODUTO NÃO ENCONTRADO: código '+code+'. Cadastre esse código no produto antes de vender.';message('Produto não encontrado para o código '+code+'. Nenhum item foi adicionado.',true);$('barcodeInput').focus();return;}
 $('saleProduct').value=String(product.id);
 $('salePrice').value=Number(product.price||0).toFixed(2);
 $('saleQty').value='1';
 addSaleItem();
 $('barcodeStatus').textContent=product.name+' • '+brl(product.price)+' • estoque: '+qty(product.stock);
 $('barcodeInput').value='';
 $('barcodeInput').focus();
}
function stopBarcodeScanner(){
 barcodeScanActive=false;
 if(barcodeFrame)cancelAnimationFrame(barcodeFrame);
 barcodeFrame=null;barcodeBusy=false;
 if(barcodeStream){barcodeStream.getTracks().forEach(track=>track.stop());barcodeStream=null;}
 const video=$('barcodeVideo');if(video){video.pause();video.srcObject=null;video.hidden=true;}
 if(html5BarcodeScanner){const scanner=html5BarcodeScanner;html5BarcodeScanner=null;scanner.stop().catch(()=>{}).finally(()=>{try{scanner.clear();}catch(e){}});}
 if($('barcodeReader'))$('barcodeReader').hidden=true;
 $('stopBarcodeCamera').hidden=true;
}
async function scanBarcodeFrame(){
 if(!barcodeScanActive||!barcodeDetector||!barcodeVideo)return;
 if(!barcodeBusy&&barcodeVideo.readyState>=2){
  barcodeBusy=true;
  try{
   const found=await barcodeDetector.detect(barcodeVideo);
   if(found?.length&&found[0].rawValue){
    const value=found[0].rawValue;
    stopBarcodeScanner();
    addSaleByBarcode(value);
    return;
   }
  }catch(err){$('barcodeStatus').textContent='Não consegui ler. Aproxime o código e mantenha a câmera firme.';}
  finally{barcodeBusy=false;}
 }
 if(barcodeScanActive)barcodeFrame=requestAnimationFrame(scanBarcodeFrame);
}
async function startBarcodeScanner(){
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){message('A câmera exige acesso seguro (HTTPS) e permissão do navegador.',true);return;}
 try{
  $('stopBarcodeCamera').hidden=false;$('barcodeStatus').textContent='Preparando a câmera traseira...';
  // Prioriza o leitor dedicado: costuma ser mais consistente que BarcodeDetector nativo.
  if(window.Html5Qrcode){
   $('barcodeReader').hidden=false;
   html5BarcodeScanner=new Html5Qrcode('barcodeReader');
   let decodedOnce=false;
   await html5BarcodeScanner.start({facingMode:'environment'},{fps:15,qrbox:{width:280,height:140},aspectRatio:1.777,disableFlip:false},
    decoded=>{if(decodedOnce)return;decodedOnce=true;$('barcodeStatus').textContent='Código lido: '+decoded;stopBarcodeScanner();addSaleByBarcode(decoded);},
    ()=>{if(!decodedOnce)$('barcodeStatus').textContent='Câmera ativa. Aproxime o código de barras da área de leitura e mantenha-o focado.';}
   );
   if(!decodedOnce)$('barcodeStatus').textContent='Câmera ativa. Aponte para o código de barras.';
   return;
  }
  if('BarcodeDetector' in window){
   const formats=['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf'];
   const supported=typeof BarcodeDetector.getSupportedFormats==='function'?await BarcodeDetector.getSupportedFormats():formats;
   const accepted=formats.filter(f=>supported.includes(f));
   if(!accepted.length)throw new Error('Este navegador não oferece formatos de código de barras compatíveis.');
   barcodeDetector=new BarcodeDetector({formats:accepted});
   barcodeVideo=$('barcodeVideo');barcodeStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   barcodeVideo.srcObject=barcodeStream;barcodeVideo.hidden=false;await barcodeVideo.play();
   $('barcodeStatus').textContent='Aponte a câmera para o código de barras.';barcodeScanActive=true;scanBarcodeFrame();return;
  }
  throw new Error('Leitor indisponível. Atualize a página ou digite o código.');
 }catch(err){stopBarcodeScanner();message('Não foi possível iniciar a leitura: '+(err?.message||String(err)),true);$('barcodeStatus').textContent='Não foi possível iniciar o leitor. Você pode digitar o código manualmente.';}
}
async function finalizeSale(e){
 e.preventDefault();if(!saleCart.length){message('Adicione pelo menos um produto.',true);return;}
 const subtotal=saleCart.reduce((a,x)=>a+x.qty*x.unit_price,0),discount=Number($('saleDiscount').value||0),total=Math.round((subtotal-discount)*100)/100,paid=Number($('salePaid').value||0);
 if(discount<0||discount>subtotal||paid<0||paid>total){message('Confira o desconto e o valor recebido.',true);return;}
 const paid2=Number($('salePaid2').value||0);if(paid2<0||paid+paid2>total){message('A soma dos pagamentos ultrapassa o total da venda.',true);return;}const payments=[];if(paid>0)payments.push({method:$('saleMethod').value,amount:paid});if(paid2>0)payments.push({method:$('saleMethod2').value,amount:paid2});
 const {data,error}=await sb.rpc('emporio_finalize_sale',{p_customer_id:$('saleCustomer').value?Number($('saleCustomer').value):null,p_discount:discount,p_items:saleCart.map(x=>({product_id:x.product_id,qty:x.qty,unit_price:x.unit_price})),p_payments:payments,p_notes:$('saleNotes').value.trim()||null});
 if(error){message('Venda não finalizada: '+error.message,true);return;}
 saleCart=[];$('saleForm').reset();$('saleQty').value='1';$('saleDiscount').value='0';$('salePaid').value='0';$('salePaid2').value='0';await refresh();await loadBusinessData();updateSaleCart();message('Venda registrada e estoque baixado.');
}


function updatePurchaseCart(){
 $('purchaseCart').innerHTML=purchaseCart.map((x,i)=>'<div class="purchase-item"><div class="purchase-item-main"><label for="purchaseDesc'+i+'">Descrição do produto (pode editar)</label><input id="purchaseDesc'+i+'" data-pdesc="'+i+'" value="'+esc(x.name)+'" aria-label="Descrição do produto"><small>'+qty(x.qty)+' × '+brl(x.unit_cost)+' = <b>'+brl(x.qty*x.unit_cost)+'</b></small></div><button type="button" class="mini light" data-premove="'+i+'" aria-label="Remover item">Remover</button></div>').join('')||'<p class="muted">Nenhum item ainda. Importe o XML ou adicione um produto manualmente.</p>';
 $('purchaseCart').querySelectorAll('[data-pdesc]').forEach(input=>input.addEventListener('input',()=>{const item=purchaseCart[Number(input.dataset.pdesc)];if(item)item.name=input.value;}));
 $('purchaseCart').querySelectorAll('[data-premove]').forEach(b=>b.addEventListener('click',()=>{purchaseCart.splice(Number(b.dataset.premove),1);updatePurchaseCart();}));
 const sub=purchaseCart.reduce((a,x)=>a+x.qty*x.unit_cost,0),d=Number($('purchaseDiscount').value||0);$('purchaseTotal').textContent='Total da compra: '+brl(Math.max(0,sub-d));
}
function addPurchaseItem(){
 const p=productsCache.find(x=>String(x.id)===$('purchaseProduct').value),q=Number($('purchaseQty').value),cost=Number($('purchaseCost').value);
 if(!p||q<=0||cost<0){message('Selecione o produto e informe quantidade e custo.',true);return;}
 purchaseCart.push({product_id:p.id,name:p.name,qty:q,unit_cost:cost});updatePurchaseCart();hideMessage();
}

function parseDanfeNumber(value){
 const v=String(value||'').trim();
 if(v.includes(',')) return Number(v.replace(/\./g,'').replace(',','.'));
 return Number(v);
}
function parseDanfeProductLine(line){
 const clean=String(line||'').replace(/\s+/g,' ').trim();
 const tail=clean.match(/(?:^|\s)([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/);
 if(!tail)return null;
 const before=clean.slice(0,tail.index).trim();
 const tokens=before.split(' ');
 const ncmIndex=tokens.findIndex((t,i)=>i>0&&/^\d{8}$/.test(t));
 if(ncmIndex<2)return null;
 const code=tokens[0],name=tokens.slice(1,ncmIndex).join(' ').trim();
 const unit=tokens[tokens.length-1];
 const qtyValue=parseDanfeNumber(tail[1]),unitCost=parseDanfeNumber(tail[2]),total=parseDanfeNumber(tail[3]);
 if(!code||!name||!Number.isFinite(qtyValue)||qtyValue<=0||!Number.isFinite(unitCost)||unitCost<0||!Number.isFinite(total))return null;
 return {code,name,unit:/^[A-Z]{1,5}$/i.test(unit)?unit.toUpperCase():'UN',qty:qtyValue,unit_cost:unitCost,total};
}
function xmlText(parent,tag){
 const node=parent?.getElementsByTagNameNS('*',tag)?.[0];
 return node?.textContent?.trim()||'';
}
function normalizeProductName(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
async function readInvoiceXml(file){
 const status=$('pdfImportStatus');status.hidden=false;status.textContent='Lendo o XML da NF-e...';
 try{
  const source=await file.text(),doc=new DOMParser().parseFromString(source,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('O arquivo XML está inválido ou incompleto.');
  const inf=doc.getElementsByTagNameNS('*','infNFe')[0];
  if(!inf)throw new Error('Não encontrei os dados da NF-e neste XML.');
  const invoice=xmlText(inf,'nNF');
  if(invoice)$('purchaseInvoice').value=invoice;
  const details=Array.from(inf.getElementsByTagNameNS('*','det'));
  if(!details.length)throw new Error('A NF-e não contém itens de produtos.');
  const found=details.map(det=>{
   const prod=det.getElementsByTagNameNS('*','prod')[0];
   if(!prod)return null;
   const code=xmlText(prod,'cProd'),ean=xmlText(prod,'cEAN'),name=xmlText(prod,'xProd');
   const qtyValue=Number(xmlText(prod,'qCom').replace(',','.'));
   const total=Number(xmlText(prod,'vProd').replace(',','.'));
   const unitCost=Number(xmlText(prod,'vUnCom').replace(',','.'))|| (qtyValue?total/qtyValue:NaN);
   const unit=xmlText(prod,'uCom')||'UN';
   if(!name||!Number.isFinite(qtyValue)||qtyValue<=0||!Number.isFinite(unitCost)||unitCost<0)return null;
   return {code,ean,name,qty:qtyValue,unit_cost:unitCost,unit};
  }).filter(Boolean);
  if(!found.length)throw new Error('Não consegui identificar itens válidos nesta NF-e.');
  let added=0,created=0,matched=0;
  for(const item of found){
   const code=String(item.code||'').trim().toLowerCase(),ean=String(item.ean||'').trim().toLowerCase(),name=normalizeProductName(item.name);
   let p=productsCache.find(x=>(code&&String(x.code||'').trim().toLowerCase()===code)||(ean&&String(x.code||'').trim().toLowerCase()===ean)||normalizeProductName(x.name)===name);
   if(!p){
    const {data,error}=await sb.from('emporio_products').insert({code:item.code||null,name:item.name,unit:item.unit||'UN',cost:item.unit_cost,price:0,created_by:currentUser.id}).select().single();
    if(error)throw new Error('Falha ao cadastrar "'+item.name+'": '+error.message);
    p=data;productsCache.push(p);created++;
   }else{
    matched++;
    if(!p.code&&item.code){
     const {data,error}=await sb.from('emporio_products').update({code:item.code}).eq('id',p.id).select().single();
     if(!error&&data){p=data;productsCache=productsCache.map(x=>x.id===p.id?p:x);}
    }
   }
   const existing=purchaseCart.find(x=>x.product_id===p.id&&Math.abs(x.unit_cost-item.unit_cost)<0.0001);
   if(existing)existing.qty+=item.qty;
   else purchaseCart.push({product_id:p.id,name:p.name,qty:item.qty,unit_cost:item.unit_cost});
   added++;
  }
  await refresh();updatePurchaseCart();
  status.textContent='XML lido: '+added+' item(ns), '+created+' produto(s) novo(s) e '+matched+' já cadastrado(s). Confira os itens e registre a compra para atualizar estoque e custo médio. Preço de venda preservado.';
 }catch(err){status.textContent='Não foi possível importar o XML: '+(err?.message||String(err));}
}
async function readInvoiceFile(file){
 if(!file)return;
 if(/\.xml$/i.test(file.name||'')||/xml/i.test(file.type||''))return readInvoiceXml(file);
 return readInvoicePdf(file);
}
async function readInvoicePdf(file){
 const status=$('pdfImportStatus');status.hidden=false;status.textContent='Lendo a nota fiscal...';
 if(!file){status.textContent='Nenhum arquivo selecionado.';return;}
 const isPdf=file.type==='application/pdf'||/\.pdf$/i.test(file.name||'');
 if(!isPdf||file.size>15*1024*1024){status.textContent='Selecione um arquivo PDF válido de até 15 MB.';return;}
 if(!window.pdfjsLib){status.textContent='O leitor de PDF não carregou. Atualize a página com Ctrl+F5 e tente novamente.';return;}
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 try{
  const bytes=await file.arrayBuffer(),pdf=await pdfjsLib.getDocument({data:bytes}).promise;
  const found=[];
  for(let n=1;n<=pdf.numPages;n++){
   const page=await pdf.getPage(n),content=await page.getTextContent();
   const items=content.items.filter(x=>x.str&&x.str.trim()).map(x=>({text:x.str.trim(),x:x.transform[4],y:x.transform[5]})).sort((a,b)=>b.y-a.y||a.x-b.x);
   const rows=[];
   for(const item of items){
    let row=rows.find(r=>Math.abs(r.y-item.y)<=2.5);
    if(!row){row={y:item.y,parts:[]};rows.push(row);}
    row.parts.push(item);
   }
   rows.sort((a,b)=>b.y-a.y);
   for(const row of rows){
    const line=row.parts.sort((a,b)=>a.x-b.x).map(x=>x.text).join(' ').replace(/\s+/g,' ').trim();
    const item=parseDanfeProductLine(line);
    if(item)found.push(item);
   }
  }
  if(!found.length){
   status.textContent='O PDF foi selecionado, mas não consegui identificar as linhas dos produtos com segurança. Se a nota for digitalizada como imagem, será necessário o XML da NF-e ou OCR. O PDF continuará selecionado para ser anexado à compra.';
   return;
  }
  let added=0,created=0,updated=0,skipped=0;
  for(const item of found){
   const code=String(item.code||'').trim().toLowerCase(),name=String(item.name||'').trim().toLowerCase();
   let p=productsCache.find(x=>(code&&String(x.code||'').trim().toLowerCase()===code)||String(x.name||'').trim().toLowerCase()===name);
   if(!p){
    const {data,error}=await sb.from('emporio_products').insert({code:item.code,name:item.name,unit:item.unit||'UN',cost:item.unit_cost,price:0,created_by:currentUser.id}).select().single();
    if(error){status.textContent='Falha ao cadastrar "'+item.name+'": '+error.message+'. Os demais itens não foram processados.';return;}
    p=data;productsCache.push(p);created++;
   }else{
    if(!p.code&&item.code){const {data,error}=await sb.from('emporio_products').update({code:item.code}).eq('id',p.id).select().single();if(!error&&data){p=data;productsCache=productsCache.map(x=>x.id===p.id?p:x);}}
    updated++;
   }
   const existing=purchaseCart.find(x=>x.product_id===p.id&&Math.abs(x.unit_cost-item.unit_cost)<0.0001);
   if(existing)existing.qty+=item.qty;
   else purchaseCart.push({product_id:p.id,name:p.name,qty:item.qty,unit_cost:item.unit_cost});
   added++;
  }
  await refresh();updatePurchaseCart();
  status.textContent='Leitura concluída: '+added+' item(ns), '+created+' produto(s) novo(s) e '+updated+' já cadastrado(s). '+skipped+' ignorado(s). Confira a compra e registre para atualizar o estoque e o custo médio. O preço de venda não será alterado.';
 }catch(err){status.textContent='Não foi possível ler este PDF: '+(err?.message||String(err));}
}
async function finalizePurchase(e){
 e.preventDefault();if(!purchaseCart.length){message('Adicione pelo menos um produto à compra.',true);return;}
 if(purchaseCart.some(x=>!String(x.name||'').trim())){message('Preencha a descrição de todos os produtos antes de registrar.',true);return;}
 for(const item of purchaseCart){
  const product=productsCache.find(p=>p.id===item.product_id);
  if(product&&product.name!==item.name.trim()){
   const {data,error}=await sb.from('emporio_products').update({name:item.name.trim()}).eq('id',item.product_id).select().single();
   if(error){message('Não foi possível atualizar a descrição de "'+product.name+'": '+error.message,true);return;}
   Object.assign(product,data);item.name=data.name;
  }
 }
 const sub=purchaseCart.reduce((a,x)=>a+x.qty*x.unit_cost,0),discount=Number($('purchaseDiscount').value||0),total=Math.round((sub-discount)*100)/100,paid=Number($('purchasePaid').value||0);
 if(discount<0||discount>sub||paid<0||paid>total){message('Confira desconto e valor pago.',true);return;}
 const paid2=Number($('purchasePaid2').value||0);if(paid2<0||paid+paid2>total){message('A soma dos pagamentos ultrapassa o total da compra.',true);return;}const payments=[];if(paid>0)payments.push({method:$('purchaseMethod').value,amount:paid});if(paid2>0)payments.push({method:$('purchaseMethod2').value,amount:paid2});
 const {data,error}=await sb.rpc('emporio_finalize_purchase',{p_supplier_id:$('purchaseSupplier').value?Number($('purchaseSupplier').value):null,p_discount:discount,p_items:purchaseCart.map(x=>({product_id:x.product_id,qty:x.qty,unit_cost:x.unit_cost})),p_payments:payments,p_invoice_number:$('purchaseInvoice').value.trim()||null,p_notes:$('purchaseNotes').value.trim()||null});
 if(error){message('Compra não registrada: '+error.message,true);return;}
 const attachment=$('purchasePdf').files?.[0];let pdfMessage='';if(attachment){const isXml=/\.xml$/i.test(attachment.name||'')||/xml/i.test(attachment.type||''),isPdf=attachment.type==='application/pdf'||/\.pdf$/i.test(attachment.name||''),contentType=isXml?'application/xml':'application/pdf';if((!isXml&&!isPdf)||attachment.size>15*1024*1024){pdfMessage=' O anexo não foi enviado: selecione XML ou PDF de até 15 MB.';}else{const path='compras/'+data+'/'+Date.now()+'-'+attachment.name.replace(/[^a-zA-Z0-9._-]/g,'_');const up=await sb.storage.from('emporio-notas').upload(path,attachment,{contentType,upsert:false});if(up.error){pdfMessage=' Compra registrada, mas falhou o envio do anexo: '+up.error.message;}else{const saved=await sb.from('emporio_purchases').update({invoice_pdf_path:path}).eq('id',data);if(saved.error)pdfMessage=' Anexo enviado, mas não foi vinculado à compra: '+saved.error.message;}}}
 purchaseCart=[];$('purchaseForm').reset();$('purchaseDiscount').value='0';$('purchasePaid').value='0';$('purchasePaid2').value='0';await refresh();await loadBusinessData();updatePurchaseCart();message('Compra registrada e custo médio atualizado.'+pdfMessage,!!pdfMessage);
}
function updateOsCart(){
 $('osCart').innerHTML=osCart.map((x,i)=>'<div class="cart-row"><span>'+esc(x.name)+' • '+qty(x.qty)+' × '+brl(x.unit_price)+'</span><b>'+brl(x.qty*x.unit_price)+'</b><button type="button" class="mini light" data-oremove="'+i+'">×</button></div>').join('')||'<p class="muted">Nenhuma peça adicionada.</p>';
 $('osCart').querySelectorAll('[data-oremove]').forEach(b=>b.addEventListener('click',()=>{osCart.splice(Number(b.dataset.oremove),1);updateOsCart();}));
 $('osServicesList').innerHTML=osServices.map((s,i)=>'<div class="card" style="margin:8px 0"><div class="grid"><div><label>Serviço '+(i+1)+'</label><input data-os-service="'+i+'" data-service-field="description" value="'+esc(s.description)+'" placeholder="Ex.: troca de óleo, regulagem..." required></div><div><label>Mão de obra (R$)</label><input data-os-service="'+i+'" data-service-field="unit_price" type="number" min="0" step=".01" value="'+Number(s.unit_price||0).toFixed(2)+'"></div></div><button type="button" class="mini light" data-os-service-remove="'+i+'">Remover serviço</button></div>').join('')||'<p class="muted">Nenhum serviço adicionado. Inclua cada serviço separadamente.</p>';
 $('osServicesList').querySelectorAll('[data-os-service]').forEach(el=>el.addEventListener('input',()=>{const s=osServices[Number(el.dataset.osService)];if(s)s[el.dataset.serviceField]=el.dataset.serviceField==='unit_price'?Number(el.value):el.value;}));
 $('osServicesList').querySelectorAll('[data-os-service-remove]').forEach(b=>b.addEventListener('click',()=>{osServices.splice(Number(b.dataset.osService),1);updateOsCart();}));
 const parts=osCart.reduce((a,x)=>a+x.qty*x.unit_price,0),labor=osServices.reduce((a,x)=>a+Number(x.unit_price||0),0);
 $('osLaborTotal').textContent='Total da mão de obra: '+brl(labor);$('osTotal').textContent='Total da O.S.: '+brl(parts+labor);
}
function addOsService(){
 const desc=$('osServiceDescription').value.trim(),price=Number($('osServicePrice').value||0);
 if(!desc||!Number.isFinite(price)||price<0){message('Informe a descrição e um valor válido para o serviço.',true);return;}
 osServices.push({description:desc,unit_price:price,qty:1});$('osServiceDescription').value='';$('osServicePrice').value='0';updateOsCart();$('osServiceDescription').focus();hideMessage();
}
function addOsItem(){
 const p=productsCache.find(x=>String(x.id)===$('osProduct').value),q=Number($('osQty').value),price=Number($('osPrice').value);
 if(!p||q<=0||price<0){message('Selecione a peça e informe quantidade e preço.',true);return;}
 osCart.push({product_id:p.id,name:p.name,qty:q,unit_price:price});updateOsCart();hideMessage();
}
async function createServiceOrder(e){
 e.preventDefault();
 const submit=$('serviceOrderForm').querySelector('button[type="submit"]');
 if(submit.disabled)return;
 if(!$('osCustomer').value){message('Selecione um cliente cadastrado.',true);return;}
 const labor=osServices.reduce((sum,x)=>sum+Number(x.unit_price||0),0),km=$('osKm').value.trim();
 if(!Number.isFinite(labor)||labor<0||osServices.some(x=>!String(x.description||'').trim()||!Number.isFinite(Number(x.unit_price))||Number(x.unit_price)<0)){message('Confira as descrições e os valores de cada serviço.',true);return;}
 if(km!==''&&(!Number.isFinite(Number(km))||Number(km)<0)){message('Confira a quilometragem informada.',true);return;}
 if(osCart.some(x=>!Number.isFinite(x.qty)||x.qty<=0||!Number.isFinite(x.unit_price)||x.unit_price<0)){message('Confira as peças, quantidades e preços.',true);return;}
 submit.disabled=true;submit.textContent='Salvando O.S....';hideMessage();
 try{
  const customerId=Number($('osCustomer').value);let vehicleId=selectedCustomerVehicleId;const make=$('osMake').value.trim(),model=$('osModel').value.trim(),plate=$('osPlate').value.trim().toUpperCase(),year=$('osYear').value.trim();if(!vehicleId&&(make||model||plate)){const {data:vehicle,error:vehicleError}=await sb.from('emporio_customer_vehicles').insert({customer_id:customerId,make:make||null,model:model||null,plate:plate||null,year:year||null}).select('id').single();if(vehicleError)throw vehicleError;vehicleId=vehicle.id;}if(vehicleId)await rememberCustomerVehicle(customerId,vehicleId);const {data,error}=await sb.rpc('emporio_create_service_order',{p_customer_id:customerId,p_vehicle_make:make||null,p_vehicle_model:model||null,p_vehicle_plate:plate||null,p_vehicle_year:year||null,p_odometer_km:km!==''?Number(km):null,p_complaint:$('osComplaint').value.trim()||null,p_diagnosis:$('osDiagnosis').value.trim()||null,p_labor_total:labor,p_items:osCart.map(x=>({product_id:x.product_id,qty:x.qty,unit_price:x.unit_price}))});
  if(error)throw error;
  if(!data)throw new Error('O banco não confirmou o número da ordem. Nenhuma confirmação foi apresentada.');
  if(osServices.length){const allItems=[...osCart.map(x=>({item_type:'part',product_id:x.product_id,description:x.name,qty:x.qty,unit_price:x.unit_price})),...osServices.map(x=>({item_type:'labor',product_id:null,description:x.description,qty:1,unit_price:Number(x.unit_price)}))];const savedItems=await sb.rpc('emporio_update_service_order_items',{p_order_id:Number(data),p_items:allItems});if(savedItems.error)throw new Error('O.S. criada, mas não foi possível detalhar os serviços: '+savedItems.error.message+'. Abra a O.S. e cadastre os serviços na edição.');}
  osCart=[];osServices=[];$('serviceOrderForm').reset();selectedCustomerVehicleId=null;$('osVehicleSelect').innerHTML='<option value="">Selecione primeiro o cliente</option>';$('osVehicleSelect').disabled=true;$('osQty').value='1';$('osServicePrice').value='0';
  await refresh();await loadBusinessData();updateOsCart();
  message('O.S. #'+data+' salva. As peças já foram baixadas do estoque e registradas no histórico da O.S.');
  await openServiceOrder(Number(data));
 }catch(err){message('Não foi possível salvar a O.S.: '+(err?.message||String(err)),true);}
 finally{submit.disabled=false;submit.textContent='Salvar ordem de serviço';}
}
async function openServiceOrder(id){
 const panel=$('serviceOrderDetail');panel.hidden=false;panel.innerHTML='<p class="muted">Carregando ordem de serviço...</p>';
 const [order,items]=await Promise.all([
  sb.from('emporio_service_orders').select('*').eq('id',id).maybeSingle(),
  sb.from('emporio_service_order_items').select('id,item_type,product_id,description,qty,unit_price,line_total').eq('order_id',id).order('id')
 ]);
 if(order.error||!order.data){panel.innerHTML='<p class="notice error">Não foi possível abrir esta O.S.: '+esc(order.error?.message||'Ordem não encontrada')+'</p>';return;}
 if(items.error){panel.innerHTML='<p class="notice error">Não foi possível carregar os itens: '+esc(items.error.message)+'</p>';return;}
 const o=order.data, customer=customersCache.find(c=>c.id===o.customer_id);
 const {data:osPayments,error:osPaymentsError}=await sb.from('emporio_service_order_payments').select('id,method,amount,labor_amount,parts_amount,created_at').eq('order_id',id).order('created_at');
 if(osPaymentsError){panel.innerHTML='<p class="notice error">Não foi possível consultar os recebimentos desta O.S.: '+esc(osPaymentsError.message)+'</p>';return;}
 const paidLabor=(osPayments||[]).reduce((n,x)=>n+Number(x.labor_amount||0),0),paidParts=(osPayments||[]).reduce((n,x)=>n+Number(x.parts_amount||0),0);
 const dueLabor=Math.max(0,Number(o.labor_total||0)-paidLabor),dueParts=Math.max(0,Number(o.parts_total||0)-paidParts),dueTotal=Math.max(0,Number(o.total||0)-paidLabor-paidParts);
 const statusNames={open:'Aberta',in_progress:'Em andamento',waiting_parts:'Aguardando peça',completed:'Concluída',delivered:'Entregue',cancelled:'Cancelada'};
 const logoUrl=new URL('./ChatGPT%20Image%202%20de%20mar.%20de%202026,%2011_10_34.png',location.href).href;
 const osCanEditItems=['open','in_progress','waiting_parts'].includes(order.data.status);
 let osEditItems=(items.data||[]).map(i=>({item_type:i.item_type,product_id:i.product_id,description:i.description,qty:Number(i.qty||1),unit_price:Number(i.unit_price||0)}));
 // Correção assistida da O.S. #4: separa a mão de obra já aprovada na solicitação,
 // sem alterar o total de R$ 800,00 nem tocar no estoque.
 const os4ServiceSplit=[
  {item_type:'labor',description:'Desempeno de roda dianteira',qty:1,unit_price:200},
  {item_type:'labor',description:'Substituição dos cubos internos da suspensão dianteira',qty:1,unit_price:500},
  {item_type:'labor',description:'Serviço de solda do escapamento',qty:1,unit_price:100}
 ];
 const os4CanSplit=(Number(o.order_number)===4||Number(o.id)===4)&&
  osEditItems.length===1&&osEditItems[0].item_type==='labor'&&
  Math.abs(osEditItems[0].qty*osEditItems[0].unit_price-800)<0.01&&
  /Desempeno de Roda dianteira/i.test(o.complaint||'')&&
  /Substituição dos cubos internos da suspensão dianteira/i.test(o.complaint||'')&&
  /Serviço de solda do Escapamento/i.test(o.complaint||'');
 if(os4CanSplit)osEditItems=os4ServiceSplit.map(x=>({...x}));
 const renderOsItemsEditor=()=>{
  const target=$('osItemsEditor');if(!target)return;
  if(!osCanEditItems){target.innerHTML='<h4>Peças e serviços</h4><p class="muted">Itens bloqueados porque esta O.S. não está mais aberta.</p>';return;}
  const rows=osEditItems.map((it,i)=>{
   const fields=it.item_type==='part'?'<label>Produto</label><select data-ositem="'+i+'" data-field="product_id">'+productsCache.filter(p=>p.active!==false||String(p.id)===String(it.product_id)).map(p=>'<option value="'+p.id+'" '+(String(p.id)===String(it.product_id)?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>':'<label>Descrição do serviço</label><input data-ositem="'+i+'" data-field="description" value="'+esc(it.description||'')+'" required>';
   return '<div class="card os-edit-item"><div class="os-edit-item-title">'+(it.item_type==='part'?'Peça':'Serviço '+(osEditItems.filter(x=>x.item_type==='labor').indexOf(it)+1))+'</div><div class="os-edit-fields"><div>'+fields+'</div><div><label>Quantidade</label><input type="number" min=".001" step=".001" data-ositem="'+i+'" data-field="qty" value="'+it.qty+'"></div><div><label>Valor unitário (R$)</label><input type="number" min="0" step=".01" data-ositem="'+i+'" data-field="unit_price" value="'+it.unit_price.toFixed(2)+'"></div></div><button type="button" class="mini light" data-osremove="'+i+'">Excluir item</button></div>';
  }).join('');
  const parts=osEditItems.filter(x=>x.item_type==='part').reduce((n,x)=>n+x.qty*x.unit_price,0),labor=osEditItems.filter(x=>x.item_type==='labor').reduce((n,x)=>n+x.qty*x.unit_price,0);
  target.innerHTML='<h4>Peças e serviços — editar O.S.</h4>'+(os4CanSplit?'<div class="notice">Ajuste preparado para a O.S. 4: os R$ 800,00 serão divididos nos três serviços descritos. Toque em “Salvar alterações dos itens” para gravar a separação, sem mudar o total.</div>':'')+(rows||'<p class="muted">Nenhum item lançado.</p>')+
   '<div class="card"><b>Adicionar peça/produto</b><div class="grid"><div><label>Produto cadastrado</label><select id="osNewProduct">'+productsCache.filter(p=>p.active!==false).map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('')+'</select></div><div><label>Quantidade</label><input id="osNewPartQty" type="number" min=".001" step=".001" value="1"></div><div><label>Valor unitário (R$)</label><input id="osNewPartPrice" type="number" min="0" step=".01" value="0"></div></div><button type="button" id="osAddPart">Adicionar peça</button></div>'+
   '<div class="card os-add-item"><b>Incluir outro serviço</b><div class="os-edit-fields"><div><label>Descrição</label><input id="osNewLaborDesc" placeholder="Ex.: troca de câmara, regulagem"></div><div><label>Quantidade</label><input id="osNewLaborQty" type="number" min=".001" step=".001" value="1"></div><div><label>Valor unitário (R$)</label><input id="osNewLaborPrice" type="number" min="0" step=".01" value="0"></div></div><button type="button" id="osAddLabor">+ Incluir serviço</button></div>'+
   '<p><b>Peças:</b> '+brl(parts)+' • <b>Serviços/mão de obra:</b> '+brl(labor)+' • <b>Total:</b> '+brl(parts+labor)+'</p>'+
   '<button type="button" id="osSaveItems">Salvar alterações dos itens</button><p class="muted">'+(o.stock_deducted?'Como esta O.S. já teve baixa, as alterações ajustam o estoque.':'O estoque será baixado quando a O.S. for concluída ou entregue.')+' Recebimentos já lançados serão preservados.</p>';
  target.querySelectorAll('[data-ositem]').forEach(el=>el.addEventListener('input',()=>{const it=osEditItems[Number(el.dataset.ositem)];if(!it)return;const f=el.dataset.field;it[f]=f==='product_id'?Number(el.value):f==='description'?el.value:Number(el.value);}));
  target.querySelectorAll('[data-osremove]').forEach(el=>el.addEventListener('click',()=>{osEditItems.splice(Number(el.dataset.osremove),1);renderOsItemsEditor();}));
  $('osAddPart').addEventListener('click',()=>{const p=productsCache.find(x=>String(x.id)===$('osNewProduct').value),q=Number($('osNewPartQty').value),price=Number($('osNewPartPrice').value);if(!p||q<=0||price<0){message('Confira produto, quantidade e valor da peça.',true);return;}osEditItems.push({item_type:'part',product_id:p.id,description:p.name,qty:q,unit_price:price});renderOsItemsEditor();});
  $('osAddLabor').addEventListener('click',()=>{const desc=$('osNewLaborDesc').value.trim(),q=Number($('osNewLaborQty').value),price=Number($('osNewLaborPrice').value);if(!desc||q<=0||price<0){message('Informe a descrição, quantidade e valor do serviço.',true);return;}osEditItems.push({item_type:'labor',description:desc,qty:q,unit_price:price});renderOsItemsEditor();});
  $('osSaveItems').addEventListener('click',async()=>{const b=$('osSaveItems');if(osEditItems.some(x=>!Number.isFinite(x.qty)||x.qty<=0||!Number.isFinite(x.unit_price)||x.unit_price<0||(x.item_type==='labor'&&!String(x.description||'').trim())||(x.item_type==='part'&&!x.product_id))){message('Confira os itens, quantidades e valores antes de salvar.',true);return;}b.disabled=true;b.textContent='Salvando...';const {data,error}=await sb.rpc('emporio_update_service_order_items',{p_order_id:id,p_items:osEditItems.map(x=>({item_type:x.item_type,product_id:x.item_type==='part'?x.product_id:null,description:x.description||null,qty:x.qty,unit_price:x.unit_price}))});b.disabled=false;b.textContent='Salvar alterações dos itens';if(error){message('Não foi possível atualizar os itens: '+error.message,true);return;}await refresh();await loadBusinessData();message('Peças e serviços da O.S. atualizados. Estoque e totais ajustados.');await openServiceOrder(id);});
 };
 panel.innerHTML='<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px"><img src="'+logoUrl+'" alt="Empório Bikes e Motos" style="width:150px;max-width:42%;height:auto;object-fit:contain"><h3>O.S. #'+o.order_number+'</h3></div><p><b>Cliente:</b> '+esc(customer?.name||'Cliente')+' • '+esc(customer?.phone||'')+'</p><p><b>Veículo:</b> '+esc([o.vehicle_make,o.vehicle_model,o.vehicle_year].filter(Boolean).join(' ')||'Não informado')+' • <b>Placa:</b> '+esc(o.vehicle_plate||'Não informada')+' • <b>KM:</b> '+qty(o.odometer_km)+'</p><p><b>Solicitação:</b> '+esc(o.complaint||'—')+'</p><p><b>Diagnóstico:</b> '+esc(o.diagnosis||'—')+'</p><details class="card"><summary><b>Editar dados da O.S.</b></summary><form id="editOsDetails"><div class="grid"><div><label>Marca</label><input id="editOsMake" value="'+esc(o.vehicle_make||'')+'"></div><div><label>Modelo</label><input id="editOsModel" value="'+esc(o.vehicle_model||'')+'"></div><div><label>Ano</label><input id="editOsYear" value="'+esc(o.vehicle_year||'')+'"></div><div><label>Placa</label><input id="editOsPlate" value="'+esc(o.vehicle_plate||'')+'"></div><div><label>Quilometragem</label><input id="editOsKm" type="number" min="0" step=".1" value="'+(o.odometer_km??'')+'"></div></div><label>Solicitação</label><textarea id="editOsComplaint" rows="3">'+esc(o.complaint||'')+'</textarea><label>Diagnóstico / observações</label><textarea id="editOsDiagnosis" rows="3">'+esc(o.diagnosis||'')+'</textarea><p class="muted">Altera somente dados descritivos. Não altera peças, estoque, valores ou recebimentos.</p><button type="submit">Salvar dados da O.S.</button></form></details><div id="osItemsEditor"></div><div class="card"><h4>Recebimentos desta O.S.</h4><p><b>Recebido:</b> '+brl(paidLabor+paidParts)+' • <b>Em aberto:</b> '+brl(dueTotal)+'</p><p><b>Mão de obra recebida:</b> '+brl(paidLabor)+' • <b>Peças recebidas:</b> '+brl(paidParts)+'</p>'+((osPayments||[]).map(p=>'<div class="line"><span>'+cashMethodLabel(p.method)+' • '+new Date(p.created_at).toLocaleString('pt-BR')+'</span><b>'+brl(p.amount)+'</b></div>').join('')||'<p class="muted">Nenhum recebimento registrado nesta O.S.</p>')+'<form id="osPaymentForm"><h4>Registrar recebimento</h4><div class="grid"><div><label>Valor recebido (R$)</label><input id="osPaymentAmount" type="number" min=".01" max="'+dueTotal.toFixed(2)+'" step=".01" required></div><div><label>Forma de pagamento</label><select id="osPaymentMethod"><option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="debito">Cartão de débito</option><option value="credito">Cartão de crédito</option><option value="transferencia">Transferência</option><option value="crediario">Crediário</option><option value="outro">Outro</option></select></div><div><label>Parte do recebimento destinada à mão de obra (R$)</label><input id="osPaymentLabor" type="number" min="0" max="'+dueLabor.toFixed(2)+'" step=".01" value="'+Math.min(dueLabor,dueTotal).toFixed(2)+'" required></div></div><p class="muted">O restante será destinado às peças. Limite em aberto: mão de obra '+brl(dueLabor)+' • peças '+brl(dueParts)+'.</p><button type="submit" '+(dueTotal<=0?'disabled':'')+'>Salvar recebimento</button></form></div><div class="grid"><div><label for="osDetailStatus">Situação</label><select id="osDetailStatus">'+Object.entries(statusNames).map(([v,n])=>'<option value="'+v+'" '+(o.status===v?'selected':'')+'>'+n+'</option>').join('')+'</select></div></div><div class="actions"><button type="button" id="printOs">Gerar O.S. para imprimir / PDF</button><button type="button" class="secondary" id="shareOs">Compartilhar no WhatsApp</button><button type="button" id="saveOsStatus">Salvar situação</button><button type="button" class="secondary" id="deleteOs" '+((osPayments||[]).length?'disabled title="Esta O.S. possui recebimentos e não pode ser excluída."':'')+'>Excluir O.S.</button><button type="button" class="secondary" id="closeOsDetail">Fechar detalhes</button></div>';
 renderOsItemsEditor();
 $('editOsDetails').addEventListener('submit',async e=>{e.preventDefault();const km=$('editOsKm').value.trim();if(km!==''&&(!Number.isFinite(Number(km))||Number(km)<0)){message('Confira a quilometragem.',true);return;}const b=$('editOsDetails').querySelector('button[type="submit"]');b.disabled=true;const {error}=await sb.from('emporio_service_orders').update({vehicle_make:$('editOsMake').value.trim()||null,vehicle_model:$('editOsModel').value.trim()||null,vehicle_year:$('editOsYear').value.trim()||null,vehicle_plate:$('editOsPlate').value.trim().toUpperCase()||null,odometer_km:km===''?null:Number(km),complaint:$('editOsComplaint').value.trim()||null,diagnosis:$('editOsDiagnosis').value.trim()||null}).eq('id',id);b.disabled=false;if(error){message('Não foi possível editar a O.S.: '+error.message,true);return;}await loadBusinessData();message('Dados da O.S. atualizados.');await openServiceOrder(id);});
 $('osPaymentAmount').addEventListener('input',()=>{
  const amount=Number($('osPaymentAmount').value||0);
  $('osPaymentLabor').value=Math.min(dueLabor,amount).toFixed(2);
 });
 $('osPaymentForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const amount=Number($('osPaymentAmount').value),laborAmount=Number($('osPaymentLabor').value),partsAmount=Math.round((amount-laborAmount)*100)/100;
  if(!Number.isFinite(amount)||amount<=0||amount>dueTotal+0.001||!Number.isFinite(laborAmount)||laborAmount<0||laborAmount>dueLabor+0.001||partsAmount<0||partsAmount>dueParts+0.001){message('Confira o valor recebido e a divisão entre mão de obra e peças. O valor não pode ultrapassar o saldo de cada parte.',true);return;}
  const {error}=await sb.from('emporio_service_order_payments').insert({order_id:id,method:$('osPaymentMethod').value,amount,labor_amount:laborAmount,parts_amount:partsAmount,created_by:currentUser.id});
  if(error){message('Não foi possível registrar o recebimento da O.S.: '+error.message,true);return;}
  await openServiceOrder(id);await loadBusinessData();message('Recebimento da O.S. registrado no caixa.');
 });
 $('printOs').addEventListener('click',()=>{
  const w=window.open('','_blank');if(!w){message('Permita a abertura de janelas para gerar a O.S.',true);return;}
  const printItems=os4CanSplit?os4ServiceSplit.map(i=>({...i,line_total:i.qty*i.unit_price})):items.data||[];const complaintText=String(o.complaint||'').trim();const complaintIsServicesOnly=printItems.length>0&&printItems.every(i=>i.item_type==='labor'&&complaintText.toLocaleLowerCase('pt-BR').includes(String(i.description||'').toLocaleLowerCase('pt-BR')));const complaintSection=complaintText&&!complaintIsServicesOnly?'<h2>Solicitação</h2><p>'+esc(complaintText)+'</p>':'';const rows=printItems.map(i=>'<tr><td>'+esc(i.description)+'</td><td>'+qty(i.qty)+'</td><td>'+brl(i.unit_price)+'</td><td>'+brl(i.line_total)+'</td></tr>').join('');
  w.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>O.S. #'+esc(o.order_number)+'</title><style>body{font:14px Arial;color:#222;margin:28px}h1{font-size:22px}h2{font-size:16px;border-bottom:1px solid #bbb;padding-bottom:6px;margin-top:22px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.box{border:1px solid #bbb;padding:10px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left}.total{text-align:right;font-size:17px;font-weight:bold;margin-top:18px}.foot{margin-top:45px;display:flex;justify-content:space-between}.sign{border-top:1px solid #555;width:42%;text-align:center;padding-top:6px}@media print{button{display:none}body{margin:15mm}}</style></head><body><div style="display:flex;align-items:center;gap:18px;border-bottom:3px solid #c20d1b;padding-bottom:12px"><img src="'+logoUrl+'" alt="Empório Bikes e Motos" style="width:230px;max-width:48%;height:auto;object-fit:contain"><div><h1 style="margin:0">EMPÓRIO BIKES E MOTOS</h1><p style="margin:6px 0 0">PEÇAS E SERVIÇOS • PORANGATU - GO</p></div></div><p>ORDEM DE SERVIÇO #'+esc(o.order_number)+'</p><div class="grid"><div><b>Cliente:</b> '+esc(customer?.name||'Cliente')+'<br><b>Telefone:</b> '+esc(customer?.phone||'—')+'</div><div><b>Data:</b> '+new Date(o.created_at||Date.now()).toLocaleDateString('pt-BR')+'<br><b>Situação:</b> '+esc(statusNames[o.status]||o.status)+'</div></div><h2>Veículo</h2><div class="box"><b>Marca/modelo:</b> '+esc([o.vehicle_make,o.vehicle_model].filter(Boolean).join(' ')||'—')+'<br><b>Ano:</b> '+esc(o.vehicle_year||'—')+' &nbsp; <b>Placa:</b> '+esc(o.vehicle_plate||'—')+' &nbsp; <b>KM:</b> '+qty(o.odometer_km)+'</div>'+complaintSection+'<h2>Diagnóstico / observações</h2><p>'+esc(o.diagnosis||'—')+'</p><h2>Peças e serviços</h2><table><thead><tr><th>Descrição</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead><tbody>'+rows+'</tbody></table><div class="total">Peças: '+brl(o.parts_total)+'<br>Mão de obra: '+brl(o.labor_total)+'<br>TOTAL: '+brl(o.total)+'</div><div class="foot"><div class="sign">Assinatura do cliente</div><div class="sign">Empório Bikes e Motos</div></div><p>Documento de acompanhamento de serviço. Não substitui documento fiscal.</p><button onclick="window.print()">Imprimir / Salvar em PDF</button></body></html>');w.document.close();w.focus();
 });
 $('shareOs').addEventListener('click',()=>{
  const phone=String(customer?.phone||'').replace(/\D/g,'');
  const msg='Olá, '+(customer?.name||'')+'! Segue o resumo da sua Ordem de Serviço #'+o.order_number+' da Empório Bikes e Motos.\nVeículo: '+[o.vehicle_make,o.vehicle_model].filter(Boolean).join(' ')+'\nPlaca: '+(o.vehicle_plate||'—')+'\nServiço: '+(o.complaint||'—')+'\nTotal: '+brl(o.total)+'\nSituação: '+(statusNames[o.status]||o.status)+'.';
  window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg),'_blank');
 });
 $('saveOsStatus').addEventListener('click',async()=>{const b=$('saveOsStatus');b.disabled=true;const {error}=await sb.rpc('emporio_set_service_order_status',{p_order_id:id,p_status:$('osDetailStatus').value});b.disabled=false;if(error){message('Não foi possível atualizar a situação: '+error.message,true);return;}await loadBusinessData();message('Situação da O.S. atualizada.');await openServiceOrder(id);});
 $('deleteOs').addEventListener('click',async()=>{if((osPayments||[]).length){message('Esta O.S. possui recebimentos. Para preservar o histórico financeiro, altere a situação para Cancelada em vez de excluir.',true);return;}if(!confirm('Excluir definitivamente a O.S. #'+o.order_number+'? '+(o.stock_deducted?'As peças baixadas serão devolvidas ao estoque e o estorno ficará registrado no histórico.':'Esta O.S. ainda não teve baixa de estoque, então o saldo não será alterado.')+' Esta ação não pode ser desfeita.'))return;const b=$('deleteOs');b.disabled=true;b.textContent='Excluindo...';const {error}=await sb.rpc('emporio_delete_service_order',{p_order_id:id});if(error){b.disabled=false;b.textContent='Excluir O.S.';message('Não foi possível excluir a O.S.: '+error.message,true);return;}panel.hidden=true;panel.innerHTML='';await refresh();await loadBusinessData();message(o.stock_deducted?'O.S. excluída. As peças foram devolvidas ao estoque e o estorno foi registrado.':'O.S. excluída. O estoque permaneceu inalterado porque não havia baixa de peças.');});
 $('closeOsDetail').addEventListener('click',()=>{panel.hidden=true;panel.innerHTML='';});
}


async function startDailyRecording(){
 try{
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){$('recordStatus').textContent='Este navegador não permite gravar áudio. Atualize o navegador ou use outro aparelho.';return;}
  recordStream=await navigator.mediaDevices.getUserMedia({audio:true});
  const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
  recorder=new MediaRecorder(recordStream,mime?{mimeType:mime}:{});
  const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  recorder.onstop=()=>{recordedBlob=new Blob(chunks,{type:recorder.mimeType||'audio/webm'});$('recordPreview').src=URL.createObjectURL(recordedBlob);$('recordPreview').hidden=false;$('sendReport').disabled=false;$('recordStatus').textContent='Gravação pronta. Ouça se quiser e depois envie.';recordStream?.getTracks().forEach(t=>t.stop());};
  recorder.start();$('recordStart').disabled=true;$('recordStop').disabled=false;$('sendReport').disabled=true;$('recordStatus').textContent='Gravando... fale normalmente. Toque em Parar quando terminar.';
 }catch(e){$('recordStatus').textContent='Não foi possível acessar o microfone: '+e.message;}
}
function stopDailyRecording(){if(recorder&&recorder.state!=='inactive'){recorder.stop();$('recordStop').disabled=true;$('recordStart').disabled=false;}}
async function sendDailyReport(){
 if(!recordedBlob||!currentUser)return;
 const btn=$('sendReport');btn.disabled=true;$('recordStatus').textContent='Enviando áudio com segurança...';
 try{
  const ext=recordedBlob.type.includes('mp4')?'m4a':'webm';
  const path=currentUser.id+'/'+Date.now()+'.'+ext;
  const {error:upErr}=await sb.storage.from('daily-reports').upload(path,recordedBlob,{contentType:recordedBlob.type,upsert:false});
  if(upErr)throw upErr;
  const {data:row,error:dbErr}=await sb.from('emporio_daily_reports').insert({report_date:$('reportDate').value||new Date().toLocaleDateString('en-CA'),note:$('reportNote').value.trim()||null,audio_path:path,status:'pending',created_by:currentUser.id}).select().single();
  if(dbErr){await sb.storage.from('daily-reports').remove([path]);throw dbErr;}
  $('recordStatus').textContent='Áudio enviado! O sistema está preparando a transcrição.';
  const {data:trans,error:transErr}=await sb.functions.invoke('transcribe-daily-report',{body:{report_id:row.id}});
  if(transErr) $('recordStatus').textContent='Áudio salvo. A transcrição automática precisa ser configurada no servidor; o relatório já está disponível para revisão.';
  else $('recordStatus').textContent='Áudio enviado e transcrito. Aguarde a revisão.';
  recordedBlob=null;$('recordPreview').hidden=true;$('recordPreview').removeAttribute('src');$('sendReport').disabled=true;$('reportNote').value='';
  if(reportRole==='admin')await loadDailyReports();
 }catch(e){$('recordStatus').textContent='Não foi possível enviar: '+e.message;btn.disabled=false;}
}
async function loadDailyReports(){
 if(reportRole!=='admin')return;
 const {data,error}=await sb.from('emporio_daily_reports').select('id,report_date,note,transcript,status,audio_path,created_at,created_by').order('created_at',{ascending:false}).limit(40);
 if(error){$('dailyReportsList').innerHTML='<p class="muted">Não foi possível carregar relatórios. Verifique se a instalação SQL foi executada.</p>';return;}
 if(!data?.length){$('dailyReportsList').innerHTML='<p class="muted">Nenhum relatório recebido ainda.</p>';return;}
 const rows=await Promise.all(data.map(async r=>{const {data:u}=await sb.storage.from('daily-reports').createSignedUrl(r.audio_path,3600);return {r,url:u?.signedUrl||''};}));
 $('dailyReportsList').innerHTML=rows.map(({r,url})=>'<div class="line" style="display:block"><b>'+esc(new Date(r.report_date+'T12:00:00').toLocaleDateString('pt-BR'))+' • '+esc(r.status)+'</b><p>'+esc(r.note||'Sem observação')+'</p>'+(url?'<audio controls src="'+esc(url)+'" style="width:100%"></audio>':'<small>Áudio indisponível</small>')+'<label>Transcrição / conferência</label><textarea data-transcript="'+r.id+'" rows="4" style="width:100%;padding:10px;border:1px solid #cfd4da;border-radius:9px;font:inherit">'+esc(r.transcript||'')+'</textarea><div class="actions"><button type="button" class="secondary" data-save-report="'+r.id+'">Salvar revisão</button><button type="button" data-approve-report="'+r.id+'" '+(r.status==='approved'?'disabled':'')+'>Aprovar relatório</button><button type="button" class="light" data-delete-report="'+r.id+'">Excluir</button></div></div>').join('');
 $('dailyReportsList').querySelectorAll('[data-save-report]').forEach(b=>b.addEventListener('click',()=>saveDailyReport(Number(b.dataset.saveReport),false)));
 $('dailyReportsList').querySelectorAll('[data-approve-report]').forEach(b=>b.addEventListener('click',()=>saveDailyReport(Number(b.dataset.approveReport),true)));
 $('dailyReportsList').querySelectorAll('[data-delete-report]').forEach(b=>b.addEventListener('click',()=>deleteDailyReport(Number(b.dataset.deleteReport))));
}
async function deleteDailyReport(id){
 if(reportRole!=='admin'){message('Somente a administradora pode excluir relatórios.',true);return;}
 if(!confirm('Excluir este relatório e sua gravação? Esta ação não pode ser desfeita.'))return;
 const {data,error}=await sb.from('emporio_daily_reports').delete().eq('id',id).select('audio_path').single();
 if(error){message('Não foi possível excluir o relatório: '+error.message,true);return;}
 if(data?.audio_path){
  const {error:storageError}=await sb.storage.from('daily-reports').remove([data.audio_path]);
  if(storageError)message('Relatório excluído, mas o arquivo de áudio não pôde ser removido do armazenamento: '+storageError.message,true);
  else message('Relatório e gravação excluídos.');
 }else message('Relatório excluído.');
 await loadDailyReports();
}
async function saveDailyReport(id,approve){
 const field=document.querySelector('[data-transcript="'+id+'"]');const status=approve?'approved':'reviewed';
 const {error}=await sb.from('emporio_daily_reports').update({transcript:field.value.trim(),status,reviewed_by:currentUser.id,reviewed_at:new Date().toISOString()}).eq('id',id);
 if(error){message('Não foi possível salvar a revisão: '+error.message,true);return;}
 message(approve?'Relatório aprovado. Nenhum valor foi lançado no caixa.':'Revisão salva.');await loadDailyReports();
}


function cashDateBounds(date){
 const start=new Date(date+'T00:00:00');
 const end=new Date(start);end.setDate(end.getDate()+1);
 return {start:start.toISOString(),end:end.toISOString()};
}
function cashSum(rows,method=null){
 return (rows||[]).filter(x=>!method||x.method===method).reduce((sum,x)=>sum+Number(x.amount||0),0);
}
function cashMethodLabel(method){
 return ({dinheiro:'Dinheiro',pix:'Pix',debito:'Cartão de débito',credito:'Cartão de crédito',transferencia:'Transferência',crediario:'Crediário',outro:'Outro'})[method]||String(method||'Não informado');
}
function cashCategoryLabel(category){
 return ({sangria:'Sangria',despesa:'Despesa',retirada:'Retirada',suprimento:'Suprimento',outro:'Outro lançamento'})[category]||'Outro lançamento';
}
function cashAllReceipts(){
 return [...cashSalesPayments.map(x=>({...x,receipt_type:'Peças / venda',labor_amount:0,parts_amount:Number(x.amount||0)})),...cashOsPayments];
}
function renderCashDailyReport(opening,manualIn,manualOut,closing){
 const receipts=cashAllReceipts();
 const saleTotal=cashSum(receipts),purchaseTotal=cashSum(cashPurchasePayments);
 const operatingIn=manualIn.filter(x=>x.movement_category==='outro');
 const operatingOut=manualOut.filter(x=>['despesa','outro'].includes(x.movement_category));
 const inTotal=cashSum(manualIn),outTotal=cashSum(manualOut);
 const result=Math.round((saleTotal+cashSum(operatingIn)-purchaseTotal-cashSum(operatingOut))*100)/100;
 const labor=cashOsPayments.reduce((n,x)=>n+Number(x.labor_amount||0),0);
 const parts=receipts.reduce((n,x)=>n+Number(x.parts_amount||0),0);
 const sangria=manualOut.filter(x=>x.movement_category==='sangria').reduce((n,x)=>n+Number(x.amount||0),0);
 const expenses=manualOut.filter(x=>['despesa','outro'].includes(x.movement_category)).reduce((n,x)=>n+Number(x.amount||0),0);
 const withdrawals=manualOut.filter(x=>x.movement_category==='retirada').reduce((n,x)=>n+Number(x.amount||0),0);
 const supplies=manualIn.filter(x=>x.movement_category==='suprimento').reduce((n,x)=>n+Number(x.amount||0),0);
 const saleCount=new Set(cashSalesPayments.map(x=>x.sale_id).filter(Boolean)).size;
 const purchaseCount=new Set(cashPurchasePayments.map(x=>x.purchase_id).filter(Boolean)).size;
 $('cashReportDate').textContent=new Date(cashCurrentDate+'T12:00:00').toLocaleDateString('pt-BR');
 $('cashReportSalesCount').textContent=saleCount;
 $('cashReportPurchaseCount').textContent=purchaseCount;
 $('cashReportReceived').textContent=brl(saleTotal+cashSum(operatingIn));
 $('cashReportPaid').textContent=brl(purchaseTotal+cashSum(operatingOut));
 $('cashReportResult').textContent=brl(result);
 $('cashReportLabor').textContent=brl(labor);
 $('cashReportParts').textContent=brl(parts);
 $('cashReportExpenses').textContent=brl(expenses);
 $('cashReportPurchases').textContent=brl(purchaseTotal);
 $('cashReportSangria').textContent=brl(sangria);
 $('cashReportWithdrawals').textContent=brl(withdrawals);
 $('cashReportSupplies').textContent=brl(supplies);
 $('cashReportExpectedDrawer').textContent=brl(closing?.expected_cash??(Number(opening?.amount||0)+cashSum(receipts,'dinheiro')-cashSum(cashPurchasePayments,'dinheiro')+cashSum(manualIn,'dinheiro')-cashSum(manualOut,'dinheiro')));
 $('cashReportCountedDrawer').textContent=closing?brl(closing.counted_cash):'Ainda não fechado';
 $('cashReportDifference').textContent=closing?brl(closing.difference):'—';
 const methods=['dinheiro','pix','debito','credito','transferencia','crediario','outro'];
 $('cashMethodReport').innerHTML=methods.map(method=>{
  const received=cashSum(receipts,method)+cashSum(manualIn,method);
  const paid=cashSum(cashPurchasePayments,method)+cashSum(manualOut,method);
  if(!received&&!paid)return '';
  return '<tr><td>'+cashMethodLabel(method)+'</td><td>'+brl(received)+'</td><td>'+brl(paid)+'</td><td>'+brl(received-paid)+'</td></tr>';
 }).join('')||'<tr><td colspan="4">Nenhuma movimentação financeira neste dia.</td></tr>';
 const lines=[
  ...(opening?[{kind:'Abertura do caixa',method:'dinheiro',amount:Number(opening.amount||0),at:opening.created_at}]:[]),
  ...cashSalesPayments.map(x=>({kind:'Venda de peças/produtos',method:x.method,amount:Number(x.amount||0),at:x.created_at,ref:x.sale_id})),
  ...cashOsPayments.map(x=>({kind:'Recebimento O.S. #'+x.order_number+' (mão de obra '+brl(x.labor_amount)+' • peças '+brl(x.parts_amount)+')',method:x.method,amount:Number(x.amount||0),at:x.created_at,ref:null})),
  ...cashPurchasePayments.map(x=>({kind:'Pagamento de compra',method:x.method,amount:-Number(x.amount||0),at:x.created_at,ref:x.purchase_id})),
  ...manualIn.map(x=>({kind:cashCategoryLabel(x.movement_category)+' • '+(x.description||'Entrada'),method:x.method,amount:Number(x.amount||0),at:x.created_at})),
  ...manualOut.map(x=>({kind:cashCategoryLabel(x.movement_category)+' • '+(x.description||'Saída'),method:x.method,amount:-Number(x.amount||0),at:x.created_at}))
 ].sort((a,b)=>new Date(a.at)-new Date(b.at));
 $('cashReportDetails').innerHTML=lines.map(x=>'<tr><td>'+new Date(x.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+'</td><td>'+esc(x.kind)+(x.ref?' #'+esc(x.ref):'')+'</td><td>'+cashMethodLabel(x.method)+'</td><td class="'+(x.amount<0?'negative':'positive')+'">'+brl(x.amount)+'</td></tr>').join('')||'<tr><td colspan="4">Nenhum lançamento encontrado para esta data.</td></tr>';
 $('cashReportOpening').textContent=brl(opening?.amount||0);
}
async function loadCashbox(){
 const date=$('cashDate').value||new Date().toLocaleDateString('en-CA');
 cashCurrentDate=date;
 const {start,end}=cashDateBounds(date);
 const [sales,purchases,osPayments,movements,closing]=await Promise.all([
  sb.from('emporio_sale_payments').select('id,sale_id,method,amount,created_at').gte('created_at',start).lt('created_at',end).order('created_at'),
  sb.from('emporio_purchase_payments').select('id,purchase_id,method,amount,created_at').gte('created_at',start).lt('created_at',end).order('created_at'),
  sb.from('emporio_service_order_payments').select('id,order_id,method,amount,labor_amount,parts_amount,created_at,emporio_service_orders(order_number)').gte('created_at',start).lt('created_at',end).order('created_at'),
  sb.from('emporio_cash_movements').select('id,entry_date,movement_type,movement_category,method,amount,description,created_at').eq('entry_date',date).order('created_at'),
  sb.from('emporio_cash_closings').select('*').eq('entry_date',date).maybeSingle()
 ]);
 const failed=[sales,purchases,osPayments,movements,closing].find(x=>x.error);
 if(failed){$('cashMovementsList').textContent='O módulo atualizado do caixa precisa da migração SQL nova. Detalhe: '+failed.error.message;return;}
 cashSalesPayments=sales.data||[];cashPurchasePayments=purchases.data||[];cashOsPayments=(osPayments.data||[]).map(x=>({...x,order_number:x.emporio_service_orders?.order_number||x.order_id,receipt_type:'O.S.'}));cashMovements=movements.data||[];
 const opening=cashMovements.find(x=>x.movement_type==='opening');
 const manualIn=cashMovements.filter(x=>x.movement_type==='in');
 const manualOut=cashMovements.filter(x=>x.movement_type==='out');
 const receipts=cashAllReceipts();
 const saleTotal=cashSum(receipts),purchaseTotal=cashSum(cashPurchasePayments);
 const inTotal=cashSum(manualIn),outTotal=cashSum(manualOut);
 const expected=Number(opening?.amount||0)+cashSum(receipts,'dinheiro')-cashSum(cashPurchasePayments,'dinheiro')+cashSum(manualIn,'dinheiro')-cashSum(manualOut,'dinheiro');
 $('cashOpening').textContent=brl(opening?.amount||0);
 $('cashSalesTotal').textContent=brl(saleTotal);
 $('cashPurchasesTotal').textContent=brl(purchaseTotal);
 $('cashManualIn').textContent=brl(inTotal);
 $('cashManualOut').textContent=brl(outTotal);
 $('cashExpected').textContent=brl(expected);
 renderCashDailyReport(opening,manualIn,manualOut,closing.data);
 $('cashOpeningAmount').disabled=!!opening;
 $('cashOpeningForm').querySelector('button').disabled=!!opening;
 $('cashOpeningForm').querySelector('p').textContent=opening?'Abertura registrada às '+new Date(opening.created_at).toLocaleTimeString('pt-BR')+'.':'A abertura só pode ser registrada uma vez por dia.';
 $('cashCloseStatus').textContent=closing.data?'Caixa fechado em '+new Date(closing.data.closed_at).toLocaleString('pt-BR')+' • contado: '+brl(closing.data.counted_cash)+' • diferença: '+brl(closing.data.difference):'Caixa ainda não fechado.';
 $('cashCloseForm').querySelector('button').disabled=!!closing.data;
 $('cashMovementsList').innerHTML=cashMovements.map(x=>'<div class="line"><span><b>'+esc(x.movement_type==='opening'?'Abertura':cashCategoryLabel(x.movement_category))+' • '+esc(x.description)+'</b><small>'+cashMethodLabel(x.method)+' • '+new Date(x.created_at).toLocaleTimeString('pt-BR')+'</small></span><b>'+brl(x.amount)+'</b></div>').join('')||'<p class="muted">Nenhuma movimentação manual neste dia.</p>';
 const payments=[...cashSalesPayments.map(x=>({...x,kind:'Venda de peças/produtos'})),...cashOsPayments.map(x=>({...x,kind:'Recebimento de O.S. #'+x.order_number+' • M.O. '+brl(x.labor_amount)+' • Peças '+brl(x.parts_amount)})),...cashPurchasePayments.map(x=>({...x,kind:'Pagamento de compra'}))].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
 $('cashPaymentsList').innerHTML=payments.map(x=>'<div class="line"><span><b>'+esc(x.kind)+'</b><small>'+cashMethodLabel(x.method)+' • '+new Date(x.created_at).toLocaleTimeString('pt-BR')+'</small></span><b>'+brl(x.amount)+'</b></div>').join('')||'<p class="muted">Nenhum recebimento ou pagamento registrado.</p>';
 if(closing.data){$('cashCloseNotes').value=closing.data.notes||'';$('cashCounted').value=Number(closing.data.counted_cash).toFixed(2);}
}
async function saveCashOpening(e){
 e.preventDefault();const amount=Number($('cashOpeningAmount').value);
 if(!Number.isFinite(amount)||amount<0){message('Informe um valor inicial válido.',true);return;}
 const {error}=await sb.from('emporio_cash_movements').insert({entry_date:cashCurrentDate,movement_type:'opening',movement_category:'outro',method:'dinheiro',amount,description:'Abertura de caixa',created_by:currentUser.id});
 if(error){message('Não foi possível registrar a abertura: '+error.message,true);return;}
 $('cashOpeningForm').reset();await loadCashbox();message('Abertura de caixa registrada.');
}
async function saveCashEntry(e){
 e.preventDefault();const amount=Number($('cashEntryAmount').value),description=$('cashEntryDescription').value.trim(),type=$('cashEntryType').value,category=$('cashEntryCategory').value,method=$('cashEntryMethod').value;
 if(!Number.isFinite(amount)||amount<=0||!description){message('Informe valor e descrição válidos.',true);return;}
 if(type==='in'&&!['suprimento','outro'].includes(category)){message('Para entrada, selecione Suprimento ou Outro.',true);return;}
 if(type==='out'&&!['sangria','despesa','retirada','outro'].includes(category)){message('Selecione o tipo correto da saída.',true);return;}
 if(category==='sangria'&&method!=='dinheiro'){message('Sangria é retirada de dinheiro físico. Selecione Dinheiro.',true);return;}
 const {error}=await sb.from('emporio_cash_movements').insert({entry_date:cashCurrentDate,movement_type:type,movement_category:category,method,amount,description,created_by:currentUser.id});
 if(error){message('Não foi possível registrar o lançamento: '+error.message,true);return;}
 $('cashEntryForm').reset();$('cashEntryType').dispatchEvent(new Event('change'));$('cashEntryCategory').value='despesa';await loadCashbox();message(category==='sangria'?'Sangria registrada. O valor foi retirado do dinheiro previsto em caixa.':'Lançamento do caixa registrado.');
}
async function closeCashDay(e){
 e.preventDefault();const counted=Number($('cashCounted').value);
 if(!Number.isFinite(counted)||counted<0){message('Informe o dinheiro contado.',true);return;}
 const opening=cashMovements.find(x=>x.movement_type==='opening');
 const manualIn=cashMovements.filter(x=>x.movement_type==='in'),manualOut=cashMovements.filter(x=>x.movement_type==='out');
 const receipts=cashAllReceipts();
 const expected=Number(opening?.amount||0)+cashSum(receipts,'dinheiro')-cashSum(cashPurchasePayments,'dinheiro')+cashSum(manualIn,'dinheiro')-cashSum(manualOut,'dinheiro');
 const payload={entry_date:cashCurrentDate,opening_cash:Number(opening?.amount||0),sales_received:cashSum(receipts),purchases_paid:cashSum(cashPurchasePayments),manual_in:cashSum(manualIn),manual_out:cashSum(manualOut),expected_cash:expected,counted_cash:counted,difference:Math.round((counted-expected)*100)/100,notes:$('cashCloseNotes').value.trim()||null,closed_by:currentUser.id};
 const {error}=await sb.from('emporio_cash_closings').insert(payload);
 if(error){message('Não foi possível fechar o caixa: '+error.message,true);return;}
 await loadCashbox();message('Fechamento registrado. Diferença: '+brl(payload.difference));
}

async function changeProductStatus(id,active){
 const product=[...productsCache,...inactiveProductsCache].find(p=>p.id===id);if(!product)return;
 const action=active?'reativar':'inativar';
 if(!confirm('Deseja '+action+' o produto "'+product.name+'"?'))return;
 const {error}=await sb.from('emporio_products').update({active}).eq('id',id);
 if(error){message('Não foi possível '+action+' o produto: '+error.message,true);return;}
 await refresh();message('Produto '+(active?'reativado':'inativado')+'. '+(active?'Já pode ser usado nas operações.':'O histórico foi preservado.'));
}
async function deleteProduct(id){
 const product=inactiveProductsCache.find(p=>p.id===id);if(!product)return;
 if(!confirm('Excluir definitivamente "'+product.name+'"? Esta ação não pode ser desfeita. Se houver histórico vinculado, o banco impedirá a exclusão.'))return;
 const {error}=await sb.from('emporio_products').delete().eq('id',id);
 if(error){message('Não foi possível excluir: este produto provavelmente possui histórico de vendas, compras ou O.S. Inative-o para preservar os registros. Detalhe: '+error.message,true);return;}
 await refresh();message('Produto excluído.');
}

function renderInventory(){
 const q=($('inventorySearch')?.value||'').trim().toLowerCase();
 const visible=productsCache.filter(p=>(p.name+' '+(p.code||'')+' '+(p.brand||'')).toLowerCase().includes(q));
 const stockValue=productsCache.reduce((n,p)=>n+Number(p.stock||0)*Number(p.cost||0),0);
 const low=productsCache.filter(p=>Number(p.stock||0)<=Number(p.min_stock||0)).length;
 $('inventorySummary').innerHTML='<div class="stat"><b>'+productsCache.length+'</b><small>Produtos ativos</small></div><div class="stat"><b>'+qty(productsCache.reduce((n,p)=>n+Number(p.stock||0),0))+'</b><small>Unidades no estoque</small></div><div class="stat"><b>'+brl(stockValue)+'</b><small>Valor estimado a custo</small></div><div class="stat"><b>'+low+'</b><small>Abaixo do mínimo</small></div>';
 $('inventoryList').innerHTML=visible.map(p=>'<div class="line inventory-row"><div><b>'+esc(p.name)+'</b><small>'+esc(p.code||'Sem código')+' • Sistema: '+qty(p.stock)+' '+esc(p.unit)+'</small><small>Custo médio cadastrado: '+brl(p.cost)+'</small></div><div class="inventory-count"><input type="number" min="0" step=".001" inputmode="decimal" placeholder="Contagem" data-inventory-count="'+p.id+'"><button type="button" class="mini" data-inventory-save="'+p.id+'">Conferir</button></div></div>').join('')||'<p class="muted">Nenhum produto encontrado.</p>';
}
async function saveInventoryCount(id){
 const field=document.querySelector('[data-inventory-count="'+id+'"]');
 if(!field||field.value.trim()===''){message('Informe a quantidade contada antes de confirmar.',true);return;}
 const counted=Number(field.value);
 if(!Number.isFinite(counted)||counted<0){message('A quantidade contada deve ser zero ou maior.',true);return;}
 const product=productsCache.find(p=>p.id===id);
 if(!product)return;
 const note=prompt('Motivo / observação da conferência de "'+product.name+'" (opcional):')||null;
 if(!confirm('Confirmar '+qty(counted)+' '+product.unit+' para "'+product.name+'"? O saldo será ajustado de '+qty(product.stock)+' para '+qty(counted)+'.'))return;
 const {data,error}=await sb.rpc('emporio_inventory_count',{p_product_id:id,p_counted_stock:counted,p_note:note});
 if(error){message('Não foi possível registrar a contagem. Verifique se executou supabase-inventario-protecao.sql. '+error.message,true);return;}
 await refresh();await loadInventoryHistory();message('Contagem registrada. Diferença: '+qty(data.difference)+' '+product.unit+'.');
}
async function loadInventoryHistory(){
 if(!$('inventoryHistory'))return;
 const {data,error}=await sb.from('emporio_inventory_counts').select('id,product_id,system_stock,counted_stock,difference,note,counted_by,created_at').order('created_at',{ascending:false}).limit(30);
 if(error){$('inventoryHistory').innerHTML='<p class="muted">Para ativar o inventário físico, execute o arquivo supabase-inventario-protecao.sql no Supabase.</p>';return;}
 $('inventoryHistory').innerHTML=(data||[]).map(x=>{const p=[...productsCache,...inactiveProductsCache].find(y=>y.id===x.product_id);return '<div class="line"><div><b>'+esc(p?.name||('Produto #'+x.product_id))+'</b><small>'+new Date(x.created_at).toLocaleString('pt-BR')+' • Sistema '+qty(x.system_stock)+' → contado '+qty(x.counted_stock)+'</small><small>'+esc(x.note||'Sem observação')+'</small></div><strong>'+((Number(x.difference)>0?'+':'')+qty(x.difference))+'</strong></div>';}).join('')||'<p class="muted">Nenhuma conferência registrada ainda.</p>';
}

function renderMovementHistory(){
 const target=$('movementHistoryList');if(!target)return;
 const q=($('movementHistorySearch')?.value||'').trim().toLowerCase();
 const rows=movementsCache.filter(m=>{
  const p=[...productsCache,...inactiveProductsCache].find(x=>x.id===m.product_id);
  return [p?.name,p?.code,m.reason,m.note,m.reference,m.movement_type].join(' ').toLowerCase().includes(q);
 });
 target.innerHTML=rows.map(m=>{
  const p=[...productsCache,...inactiveProductsCache].find(x=>x.id===m.product_id);
  const kind=m.movement_type==='in'?'Entrada':m.movement_type==='out'?'Saída':'Ajuste';
  const sign=m.movement_type==='in'?'+':m.movement_type==='out'?'-':'±';
  return '<div class="line"><div><b>'+esc(p?.name||('Produto #'+m.product_id))+' • '+kind+'</b><small>'+new Date(m.created_at).toLocaleString('pt-BR')+' • '+esc(m.reason||'Sem motivo')+'</small><small>Saldo: '+qty(m.stock_before)+' → '+qty(m.stock_after)+(m.reference?' • Ref.: '+esc(m.reference):'')+'</small>'+(m.note?'<small>'+esc(m.note)+'</small>':'')+'</div><strong>'+sign+qty(m.qty)+'</strong></div>';
 }).join('')||'<p class="muted">Nenhuma movimentação encontrada no histórico carregado.</p>';
}
function render(){
 const total=productsCache.reduce((a,p)=>a+Number(p.stock||0),0),low=productsCache.filter(p=>Number(p.stock)<=Number(p.min_stock)).length;
 $('countProducts').textContent=productsCache.length;$('countUnits').textContent=qty(total);$('countLow').textContent=low;
 $('lowList').innerHTML=productsCache.filter(p=>Number(p.stock)<=Number(p.min_stock)).map(p=>'<div class="line"><span>'+esc(p.name)+'</span><b>'+qty(p.stock)+' '+esc(p.unit)+'</b></div>').join('')||'<p class="muted">Nenhum alerta de estoque mínimo.</p>';
 const q=($('search').value||'').toLowerCase();
 $('productList').innerHTML=productsCache.filter(p=>(p.name+' '+(p.code||'')+' '+(p.brand||'')).toLowerCase().includes(q)).map(p=>'<div class="product">'+(p.image_url?'<img class="product-thumb" src="'+esc(p.image_url)+'" alt="" loading="lazy">':'<div class="product-thumb placeholder">📷</div>')+'<div class="product-info"><b>'+esc(p.name)+'</b><small>'+esc(p.code||'Sem código')+' • '+esc(p.category||'Sem categoria')+'</small><small>Custo '+brl(p.cost)+' • Venda '+brl(p.price)+' • Mínimo '+qty(p.min_stock)+'</small></div><strong>'+qty(p.stock)+' '+esc(p.unit)+'</strong><span class="actions"><button type="button" class="mini" data-edit-product="'+p.id+'">Editar</button><button type="button" class="mini light" data-move="'+p.id+'">Movimentar</button><button type="button" class="mini light" data-inactivate-product="'+p.id+'">Inativar</button></span></div>').join('')||'<p class="muted">Nenhum produto cadastrado.</p>';
 $('movementProduct').innerHTML=productsCache.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' (saldo '+qty(p.stock)+' '+esc(p.unit)+')</option>').join('');
 $('recent').innerHTML=movementsCache.slice(0,12).map(m=>{const p=productsCache.find(x=>x.id===m.product_id);return '<div class="line"><span><b>'+esc(p?.name||'Produto')+'</b><small>'+new Date(m.created_at).toLocaleString('pt-BR')+' • '+esc(m.reason||m.movement_type)+' • saldo '+qty(m.stock_before)+' → '+qty(m.stock_after)+'</small></span><b>'+(m.movement_type==='out'?'-':m.movement_type==='in'?'+':'=')+qty(m.qty)+'</b></div>';}).join('')||'<p class="muted">Nenhuma movimentação registrada.</p>';
 renderMovementHistory();
 $('productList').querySelectorAll('[data-edit-product]').forEach(b=>b.addEventListener('click',()=>editProduct(Number(b.dataset.editProduct))));
 $('productList').querySelectorAll('[data-inactivate-product]').forEach(b=>b.addEventListener('click',()=>changeProductStatus(Number(b.dataset.inactivateProduct),false)));
 const inactiveList=$('inactiveProductList');
 if(inactiveList){
  inactiveList.innerHTML=inactiveProductsCache.filter(p=>(p.name+' '+(p.code||'')+' '+(p.brand||'')).toLowerCase().includes(q)).map(p=>'<div class="product">'+(p.image_url?'<img class="product-thumb" src="'+esc(p.image_url)+'" alt="" loading="lazy">':'<div class="product-thumb placeholder">📷</div>')+'<div class="product-info"><b>'+esc(p.name)+'</b><small>INATIVO • '+esc(p.code||'Sem código')+'</small><small>Estoque: '+qty(p.stock)+' '+esc(p.unit)+'</small></div><span class="actions"><button type="button" class="mini" data-reactivate-product="'+p.id+'">Reativar</button><button type="button" class="mini light" data-delete-product="'+p.id+'">Excluir</button></span></div>').join('')||'<p class="muted">Nenhum produto inativo.</p>';
  inactiveList.querySelectorAll('[data-reactivate-product]').forEach(b=>b.addEventListener('click',()=>changeProductStatus(Number(b.dataset.reactivateProduct),true)));
  inactiveList.querySelectorAll('[data-delete-product]').forEach(b=>b.addEventListener('click',()=>deleteProduct(Number(b.dataset.deleteProduct))));
 }
}
function editProduct(id){const p=productsCache.find(x=>x.id===id);if(!p)return;editingProductId=id;editingProductImageUrl=p.image_url||null;selectedProductPhoto=null;for(const [field,key] of Object.entries({pName:'name',pCode:'code',pCategory:'category',pBrand:'brand',pUnit:'unit',pCost:'cost',pPrice:'price',pMin:'min_stock'}))$(field).value=p[key]??'';$('pInitial').value='0';$('pMarkup').value='manual';$('pMarkupCustom').value='';$('pMarkupCustom').hidden=true;$('pInitial').disabled=true;updateProductPriceSuggestion();$('productPhoto').value='';renderProductPhotoPreview(editingProductImageUrl);$('productForm').querySelector('button[type=submit]').textContent='Salvar alterações';$('cancelProductEdit').hidden=false;$('pName').focus();window.scrollTo({top:0,behavior:'smooth'});}
function switchTab(tab){document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));['dashboard','products','inventory','movements','customers','suppliers','sales','purchases','workshop','cashbox'].forEach(id=>$(id).hidden=id!==tab);if(tab==='sales')updateSaleCart();if(tab==='purchases')updatePurchaseCart();if(tab==='workshop')updateOsCart();if(tab==='inventory')loadInventoryHistory();}
async function scanProductBarcode(){
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){message('A leitura pela câmera exige HTTPS e permissão do navegador.',true);return;}
 if(!window.Html5Qrcode){message('Leitor de câmera não carregou. Atualize a página e tente novamente.',true);return;}
 try{
  $('productBarcodeReader').hidden=false;$('productBarcodeStart').disabled=true;$('productBarcodeStop').hidden=false;
  productBarcodeScanner=new Html5Qrcode('productBarcodeReader');
  await productBarcodeScanner.start({facingMode:'environment'},{fps:12,qrbox:{width:280,height:140}},async decoded=>{
   $('pCode').value=decoded;await stopProductBarcodeScanner();message('Código de barras lido. Confira e salve o produto.');
  },()=>{});
 }catch(err){await stopProductBarcodeScanner();message('Não foi possível abrir a câmera: '+(err?.message||String(err)),true);}
}
async function stopProductBarcodeScanner(){
 if(productBarcodeScanner){const scanner=productBarcodeScanner;productBarcodeScanner=null;try{await scanner.stop();}catch(e){}try{scanner.clear();}catch(e){}}
 if($('productBarcodeReader'))$('productBarcodeReader').hidden=true;
 if($('productBarcodeStart'))$('productBarcodeStart').disabled=false;
 if($('productBarcodeStop'))$('productBarcodeStop').hidden=true;
}
async function compressProductPhoto(file){
 if(!file.type.startsWith('image/'))throw new Error('Arquivo não é uma imagem.');
 if(file.size<=180*1024)return file;
 const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=URL.createObjectURL(file);});
 const maxSide=1200,scale=Math.min(1,maxSide/Math.max(image.width,image.height)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
 canvas.getContext('2d',{alpha:false}).drawImage(image,0,0,canvas.width,canvas.height);
 URL.revokeObjectURL(image.src);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.76));
 if(!blob)throw new Error('Falha ao otimizar imagem.');
 return new File([blob],(file.name||'produto').replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg',lastModified:Date.now()});
}
function renderProductPhotoPreview(url){
 const preview=$('productPhotoPreview');if(!preview)return;
 if(url){preview.src=url;preview.hidden=false;}else{preview.removeAttribute('src');preview.hidden=true;}
}
async function uploadProductPhoto(productId){
 if(!selectedProductPhoto)return editingProductImageUrl;
 const file=selectedProductPhoto;
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Use uma foto JPG, PNG ou WEBP.');
 if(file.size>5*1024*1024)throw new Error('A foto deve ter no máximo 5 MB.');
 const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg',path=productId+'/'+Date.now()+'.'+ext;
 const {error:uploadError}=await sb.storage.from('emporio-produtos').upload(path,file,{upsert:true,contentType:file.type});
 if(uploadError)throw uploadError;
 return sb.storage.from('emporio-produtos').getPublicUrl(path).data.publicUrl;
}
function updateProductPriceSuggestion(){
 const mode=$('pMarkup').value,cost=Number($('pCost').value||0);
 const pct=mode==='custom'?Number($('pMarkupCustom').value||0):Number(mode);
 $('pMarkupCustom').hidden=mode!=='custom';
 if(mode!=='manual'&&mode!==''){
  if(mode!=='custom'||$('pMarkupCustom').value!=='')$('pPrice').value=(cost*(1+pct/100)).toFixed(2);
  $('pMarkupHelp').textContent='Preço sugerido com '+pct.toLocaleString('pt-BR')+'% sobre o custo.';
 }else $('pMarkupHelp').textContent='Preço definido manualmente.';
 const price=Number($('pPrice').value||0),profit=price-cost;
 $('pProfitPreview').textContent='Lucro bruto estimado: '+brl(profit)+' por unidade (antes de despesas e impostos).';
}
async function saveProduct(e){
 e.preventDefault();hideMessage();const payload={code:$('pCode').value.trim()||null,name:$('pName').value.trim(),category:$('pCategory').value.trim()||null,brand:$('pBrand').value.trim()||null,unit:$('pUnit').value,cost:Number($('pCost').value||0),price:Number($('pPrice').value||0),min_stock:Number($('pMin').value||0),created_by:currentUser.id};
 if(!payload.name){message('Informe o nome do produto.',true);return;}
 const wasEditing=!!editingProductId,result=wasEditing?await sb.from('emporio_products').update(payload).eq('id',editingProductId).select().single():await sb.from('emporio_products').insert(payload).select().single();
 const {data,error}=result;if(error){message('Não foi possível salvar: '+error.message,true);return;}
 const initial=wasEditing?0:Number($('pInitial').value||0);
 if(initial>0){const {error:moveError}=await sb.rpc('emporio_register_movement',{p_product_id:data.id,p_type:'in',p_qty:initial,p_reason:'Estoque inicial',p_note:'Cadastro inicial do Empório',p_reference:'ESTOQUE INICIAL'});if(moveError){message('Produto salvo, mas a entrada inicial falhou. Registre a entrada na tela Movimentações. '+moveError.message,true);}}
 try{const photoUrl=await uploadProductPhoto(data.id);if(photoUrl&&photoUrl!==data.image_url){const {error:imageError}=await sb.from('emporio_products').update({image_url:photoUrl}).eq('id',data.id);if(imageError)throw imageError;}}
 catch(photoError){message('Produto salvo, mas a foto não foi enviada: '+(photoError.message||String(photoError)),true);return;}
 editingProductId=null;selectedProductPhoto=null;editingProductImageUrl=null;$('productForm').reset();$('pUnit').value='UN';$('pMarkup').value='manual';$('pMarkupCustom').hidden=true;updateProductPriceSuggestion();renderProductPhotoPreview(null);$('productForm').querySelector('button[type=submit]').textContent='Cadastrar produto na nuvem';$('cancelProductEdit').hidden=true;$('pInitial').disabled=false;await refresh();message(wasEditing?'Produto atualizado.':'Produto cadastrado na nuvem.');
}
async function saveMovement(e){
 e.preventDefault();hideMessage();const id=Number($('movementProduct').value),type=$('movementType').value,amount=Number($('movementQty').value);
 if(!id||!amount||amount<0||(type!=='adjust'&&amount===0)){message('Selecione um produto e informe uma quantidade válida.',true);return;}
 const {error}=await sb.rpc('emporio_register_movement',{p_product_id:id,p_type:type,p_qty:amount,p_reason:$('movementReason').value,p_note:$('movementNote').value.trim()||null,p_reference:$('movementReference').value.trim()||null});
 if(error){message('Movimentação não registrada: '+error.message,true);return;}
 $('movementForm').reset();await refresh();message('Movimentação salva e saldo atualizado na nuvem.');
}
document.addEventListener('DOMContentLoaded',async()=>{
 if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
 if(!sb){message('Configuração do banco não carregou. Atualize a página.',true);return;}
 $('recordStart').addEventListener('click',startDailyRecording);$('recordStop').addEventListener('click',stopDailyRecording);$('sendReport').addEventListener('click',sendDailyReport);
 $('loginForm').addEventListener('submit',signIn);$('createAccount').addEventListener('click',signUp);$('forgot').addEventListener('click',resetPassword);$('logout').addEventListener('click',signOut);
 $('productForm').addEventListener('submit',saveProduct);$('pCost').addEventListener('input',updateProductPriceSuggestion);$('pPrice').addEventListener('input',()=>{const mode=$('pMarkup').value;if(mode!=='manual')$('pMarkup').value='manual';updateProductPriceSuggestion();});$('pMarkup').addEventListener('change',updateProductPriceSuggestion);$('pMarkupCustom').addEventListener('input',updateProductPriceSuggestion);$('productBarcodeStart').addEventListener('click',scanProductBarcode);$('productBarcodeStop').addEventListener('click',stopProductBarcodeScanner);$('productPhoto').addEventListener('change',async e=>{const original=e.target.files?.[0]||null;if(!original){selectedProductPhoto=null;renderProductPhotoPreview(editingProductImageUrl);return;}try{selectedProductPhoto=await compressProductPhoto(original);renderProductPhotoPreview(URL.createObjectURL(selectedProductPhoto));message('Foto otimizada para ocupar menos espaço.');}catch(err){selectedProductPhoto=original;renderProductPhotoPreview(URL.createObjectURL(original));message('Não foi possível reduzir a foto automaticamente; será enviada no tamanho original.',true);}});$('cancelProductEdit').addEventListener('click',()=>{editingProductId=null;selectedProductPhoto=null;editingProductImageUrl=null;$('productForm').reset();$('pUnit').value='UN';$('pMarkup').value='manual';$('pMarkupCustom').hidden=true;updateProductPriceSuggestion();$('pInitial').disabled=false;$('cancelProductEdit').hidden=true;$('productForm').querySelector('button[type=submit]').textContent='Cadastrar produto na nuvem';renderProductPhotoPreview(null);});$('movementForm').addEventListener('submit',saveMovement);
 $('cAddressZip').addEventListener('input',e=>{e.target.value=formatCustomerCep(e.target.value);});$('cAddressZip').addEventListener('blur',lookupCustomerCep);$('lookupCustomerCep').addEventListener('click',lookupCustomerCep);
 $('customerForm').addEventListener('submit',e=>saveContact('customer',e));$('supplierForm').addEventListener('submit',e=>saveContact('supplier',e));$('cancelCustomerEdit')?.addEventListener('click',()=>cancelContactEdit('customer'));
 $('customerSearch').addEventListener('input',renderBusinessData);$('supplierSearch').addEventListener('input',renderBusinessData);$('salesSearch')?.addEventListener('input',renderBusinessData);
 $('saleForm').addEventListener('submit',finalizeSale);$('addSaleItem').addEventListener('click',addSaleItem);$('saleDiscount').addEventListener('input',updateSaleCart);$('barcodeConsult').addEventListener('click',()=>consultBarcode($('barcodeInput').value));$('barcodeLookup').addEventListener('click',()=>addSaleByBarcode($('barcodeInput').value));$('barcodeInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addSaleByBarcode($('barcodeInput').value);}});$('startBarcodeCamera').addEventListener('click',startBarcodeScanner);$('stopBarcodeCamera').addEventListener('click',stopBarcodeScanner);
 $('saleProduct').addEventListener('change',()=>{const p=productsCache.find(x=>String(x.id)===$('saleProduct').value);if(p)$('salePrice').value=p.price;});
 $('purchasePdf').addEventListener('change',e=>{const file=e.target.files?.[0];$('purchasePdfName').textContent=file?'Arquivo selecionado: '+file.name:'Nenhum arquivo selecionado';if(file)readInvoiceFile(file);});$('purchaseForm').addEventListener('submit',finalizePurchase);$('addPurchaseItem').addEventListener('click',addPurchaseItem);$('purchaseDiscount').addEventListener('input',updatePurchaseCart);
 $('purchaseProduct').addEventListener('change',()=>{const p=productsCache.find(x=>String(x.id)===$('purchaseProduct').value);if(p)$('purchaseCost').value=p.cost;});
 $('serviceOrderForm').addEventListener('submit',createServiceOrder);$('osShowNewCustomer').addEventListener('click',()=>{$('osNewCustomerBox').hidden=!$('osNewCustomerBox').hidden;if(!$('osNewCustomerBox').hidden)$('osNewCustomerName').focus();});$('osSaveNewCustomer').addEventListener('click',saveCustomerFromOS);$('osCancelNewCustomer').addEventListener('click',()=>{$('osNewCustomerBox').hidden=true;});$('addOsItem').addEventListener('click',addOsItem);$('addOsService').addEventListener('click',addOsService);$('osCustomer').addEventListener('change',()=>loadCustomerVehicles($('osCustomer').value));$('osVehicleSelect').addEventListener('change',()=>{const vehicle=customerVehiclesCache.find(v=>String(v.id)===$('osVehicleSelect').value);if(vehicle)applyCustomerVehicle(vehicle,true);else{selectedCustomerVehicleId=null;$('osMake').value='';$('osModel').value='';$('osPlate').value='';$('osYear').value='';}});$('saveCustomerVehicle').addEventListener('click',saveCurrentVehicle);
 $('osProduct').addEventListener('change',()=>{const p=productsCache.find(x=>String(x.id)===$('osProduct').value);if(p)$('osPrice').value=p.price;});
 $('search').addEventListener('input',render);$('movementHistorySearch')?.addEventListener('input',renderMovementHistory);$('inventorySearch')?.addEventListener('input',renderInventory);$('inventoryList')?.addEventListener('click',e=>{const b=e.target.closest('[data-inventory-save]');if(b)saveInventoryCount(Number(b.dataset.inventorySave));});
 document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
 $('mobileMoreToggle')?.addEventListener('click',()=> $('mobileMore').classList.toggle('open'));
 $('mobileMore')?.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=> $('mobileMore').classList.remove('open')));
 const savedTheme=(()=>{try{return localStorage.getItem('emporio-theme')||'light';}catch(e){return 'light';}})();
 const applyTheme=mode=>{document.body.classList.toggle('dark-mode',mode==='dark');$('themeToggle').textContent=mode==='dark'?'☀️ Modo claro':'🌙 Modo escuro';try{localStorage.setItem('emporio-theme',mode);}catch(e){}};
 applyTheme(savedTheme);$('themeToggle')?.addEventListener('click',()=>applyTheme(document.body.classList.contains('dark-mode')?'light':'dark'));
 $('movementType').addEventListener('change',()=>{$('movementQtyLabel').textContent=$('movementType').value==='adjust'?'Novo saldo desejado':'Quantidade';});$('cashDate').value=new Date().toLocaleDateString('en-CA');
 $('cashEntryType').addEventListener('change',()=>{
  const incoming=$('cashEntryType').value==='in',category=$('cashEntryCategory');
  [...category.options].forEach(option=>{option.hidden=incoming?!['suprimento','outro'].includes(option.value):!['despesa','sangria','retirada','outro'].includes(option.value);});
  category.value=incoming?'suprimento':'despesa';
 });
 $('cashEntryType').dispatchEvent(new Event('change'));
 $('cashEntryCategory').addEventListener('change',()=>{
  if($('cashEntryCategory').value==='sangria')$('cashEntryMethod').value='dinheiro';
 });
 $('cashDate').addEventListener('change',loadCashbox);$('cashRefresh').addEventListener('click',loadCashbox);$('cashPrintReport').addEventListener('click',()=>window.print());$('cashOpeningForm').addEventListener('submit',saveCashOpening);$('cashEntryForm').addEventListener('submit',saveCashEntry);$('cashCloseForm').addEventListener('submit',closeCashDay);
 sb.auth.onAuthStateChange(async(event,session)=>{
  if(event==='PASSWORD_RECOVERY'){
   $('recoveryBox').hidden=false;
   $('loginForm').hidden=true;
   message('Defina sua nova senha para concluir a recuperação.');
  }
  if(!session){currentUser=null;showApp(false);}
 });
 await authState();
});
