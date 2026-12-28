/* Admin view model from API; mutation helpers call C# endpoints, not localStorage. */
(function(root){
'use strict';
const A=root.ShopApi,call=(m,p,b)=>A.request(m,'/api/admin/'+p,b,'admin'),read=p=>call('GET',p),num=A.num;
const kinds=['suppliers','receipts','payments','deliveries','warranties','returns'];
async function identify(){
 const user=A.ids(await A.request('GET','/api/auth/me',undefined,'admin'));
 if(!['admin','staff'].includes(user.role))throw Error('Không có quyền quản trị.');
 return user;
}
const scopes={dashboard:['products','orders','customers'],products:['products','brands','categories'],orders:['orders','customers'],customers:['customers'],inventory:['products','movements'],categories:['brands','categories'],reports:[],suppliers:['suppliers'],receipts:['receipts'],payments:['payments'],deliveries:['deliveries'],warranties:['warranties'],returns:['returns'],contacts:['contacts'],users:['users']};
function empty(user){return {version:1,current:user,products:[],brands:[],types:[],brandRows:[],categoryRows:[],customers:[],orders:[],movements:[],users:[],contacts:[],variants:{},operations:Object.fromEntries(kinds.map(k=>[k,[]])),loaded:new Set(),orderDetails:new Set()};}
async function ensure(d,keys){
 const missing=[...new Set(keys)].filter(k=>!d.loaded.has(k));
 await Promise.all(missing.map(async k=>{
  if(k==='products')d.products=await A.products('admin');
  else if(k==='brands'){d.brandRows=(await A.request('GET','/api/brands')).map(A.ids);d.brands=d.brandRows.map(x=>x.name);}
  else if(k==='categories'){d.categoryRows=(await A.request('GET','/api/categories')).map(A.ids);d.types=d.categoryRows.map(x=>x.name);}
  else if(k==='orders')d.orders=await A.orderList('admin');
  else if(k==='orderDetails'){d.orders=await A.orders('admin');d.orders.forEach(o=>d.orderDetails.add(o.id));d.loaded.add('orders');}
  else if(k==='movements')d.movements=(await read('inventory/movements')).map(A.ids);
  else if(k==='users')d.users=d.current.role==='admin'?(await read('users')).map(A.ids):[d.current];
  else if(kinds.includes(k))d.operations[k]=(await read(k)).map(A.ids);
  else if(['customers','contacts'].includes(k))d[k]=(await read(k)).map(A.ids);
  else throw Error('Phân hệ không hợp lệ.');
  d.loaded.add(k);
 }));
 return d;
}
async function load(view='dashboard',user){
 const d=empty(user||await identify());
 const keys=view==='reports'&&d.current.role!=='admin'?['products','orderDetails']:scopes[view]||scopes.dashboard;
 return ensure(d,keys);
}
async function orderDetail(d,id){
 if(d.orderDetails.has(id))return d.orders.find(o=>o.id===id);
 const o=await A.orderDetail('admin',id);
 const i=d.orders.findIndex(x=>x.id===id);if(i>=0)d.orders[i]=o;else d.orders.push(o);
 d.orderDetails.add(id);return o;
}
async function loadVariants(d,productId){
 if(Object.hasOwn(d.variants,productId))return d.variants[productId];
 return d.variants[productId]=await A.variants(productId,'admin');
}
async function loadOptionVariants(d){
 await ensure(d,['products']);
 const rows=d.products.filter(p=>p.hasVariants&&!Object.hasOwn(d.variants,p.id));
 for(let i=0;i<rows.length;i+=8)await Promise.all(rows.slice(i,i+8).map(p=>loadVariants(d,p.id)));
}
function product(d,u,x,id){if(x.image?.startsWith('data:image/'))x={...x,image:'',imageData:x.image};return call(id?'PUT':'POST','products'+(id?'/'+id:''),{...x,brandId:num(d.brandRows.find(b=>b.name===x.brand)?.id),categoryId:num(d.categoryRows.find(b=>b.name===x.type)?.id),price:num(x.price),stock:num(x.stock??d.products.find(p=>p.id===id)?.stock??0)});}
function category(d,u,kind,name,remove){const path=kind==='brands'?'brands':'categories';if(remove){const row=(kind==='brands'?d.brandRows:d.categoryRows).find(x=>x.name===name);return call('DELETE',path+'/'+row.id);}return call('POST',path,{name});}
function renameCategory(d,u,kind,oldName,name){const path=kind==='brands'?'brands':'categories';const row=(kind==='brands'?d.brandRows:d.categoryRows).find(x=>x.name===oldName);return call('PUT',path+'/'+row.id,{name});}
function operation(k,x,id){const body={...x};for(const key of ['supplierId','productId','orderId','variantId','quantity','unitCost','months'])if(key in body)body[key]=num(body[key]);if(['receipts','warranties','returns'].includes(k)&&String(x.productId).includes(':')){const [p,v]=String(x.productId).split(':');body.productId=Number(p);body.variantId=Number(v);}if(k==='deliveries'&&!body.address)delete body.address;return call(id?'PUT':'POST',k+(id?'/'+id:''),body);}
function options(d,activeOnly=false){return d.products.filter(p=>!activeOnly||p.active).flatMap(p=>{const v=d.variants[p.id]||[];return v.length?v.filter(x=>!activeOnly||x.active).map(x=>[A.lineKey(p.id,x.id),p.code+' · '+p.name+' · '+x.size+' / '+x.color+' · Còn '+x.stock]):[[p.id,p.code+' · '+p.name+' · Còn '+p.stock]]});}
root.AdminApi={load,identify,empty,ensure,orderDetail,loadVariants,loadOptionVariants,call,product,category,renameCategory,operation,options,
 customer:(d,u,x,id)=>call(id?'PUT':'POST','customers'+(id?'/'+id:''),x),
 order:(d,u,customerId,lines,id)=>call(id?'PUT':'POST','orders'+(id?'/'+id:''),{customerId:num(customerId),items:lines.map(i=>A.line(i.productId,i.quantity))}),
 transition:(d,u,id,status)=>call('PATCH','orders/'+id+'/status',{status}),
 stock:(d,u,key,quantity,reason)=>call('POST','inventory/import',{...A.line(key,quantity),reason}),
 account:(d,u,x)=>call('POST','users',x),editAccount:(d,u,id,x)=>call('PUT','users/'+id,x),toggleAccount:(d,u,id)=>call('PATCH','users/'+id+'/active',{active:!d.users.find(x=>x.id===id).active}),
 deleteAccount:(d,u,id)=>call('DELETE','users/'+id),
 change:(k,id,status,extra={})=>call('PATCH',k+'/'+id+'/status',{status,...extra})
};
})(window);
