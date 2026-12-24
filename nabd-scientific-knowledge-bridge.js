/* NABD FIT — scientific knowledge bridge for the ORIGINAL medication workflow.
 * Does not create a second search field or replace the medication engine.
 * Links the selected catalogue product to the scientific dataset and labels
 * unreviewed ingredient candidates explicitly.
 */
(()=>{
 'use strict';
 if(window.__NABD_SCIENTIFIC_BRIDGE_V2__) return;
 window.__NABD_SCIENTIFIC_BRIDGE_V2__=true;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065Fـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ').trim();
 let db=null,loading=null;
 async function load(){
  if(db)return db;
  if(!loading) loading=fetch('./nabd_scientific_knowledge.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(x=>(db=x));
  try{return await loading}catch(e){loading=null;throw e}
 }
 function productFor(name){
  const cache=window.nvCache?.get?.(name)||{};
  if(cache.db)return cache.db;
  const rows=window.nvDB?.search?.(name)||[],q=norm(name);
  return rows.find(x=>norm(x.commercial_name_en)===q||norm(x.commercial_name_ar)===q)||null;
 }
 async function lookup(name){
  const p=productFor(name);
  if(!p)return {status:'product_not_matched',product:null,ingredients:[],profiles:[]};
  const k=await load();
  const expr=(k.source_expressions||[]).find(x=>norm(x.source_scientific_name)===norm(p.scientific_name));
  if(!expr)return {status:'expression_not_linked',product:p,ingredients:[],profiles:[],datasetStatus:k.dataset_status,stats:k.statistics};
  const ids=new Set(expr.components||[]);
  const ingredients=(k.ingredients||[]).filter(i=>(i.linked_source_expression_ids||[]).includes(expr.expression_id)||ids.has(i.ingredient_id));
  const profiles=ingredients.filter(i=>i.knowledge_status==='verified'&&i.scientific_profile);
  return {status:'catalogue_expression_linked',product:p,expression:expr,ingredients,profiles,datasetStatus:k.dataset_status,stats:k.statistics};
 }
 window.nvScientificKnowledgeFor=lookup;
 function medFor(id){return (window.nabdMeds?.list?.()||[]).find(m=>String(m.id)===String(id));}
 async function enrich(item){
  const panel=item.querySelector('.med-inline-info');
  if(!panel||panel.style.display==='none'||panel.querySelector('[data-nabd-science]'))return;
  const med=medFor(item.dataset.id);if(!med)return;
  const node=document.createElement('section');node.className='nabd-science';node.dataset.nabdScience='1';
  node.innerHTML='<b>المرجع العلمي للمادة الفعالة</b><div>جارٍ مطابقة سجل المستحضر مع قاعدة المعرفة…</div>';
  panel.appendChild(node);
  try{
   const r=await lookup(med.name);if(!node.isConnected)return;
   if(r.status==='catalogue_expression_linked'){
    const names=(r.ingredients||[]).map(x=>x.preferred_name||x.name_as_listed).filter(Boolean);
    const verified=(r.profiles||[]);
    let html='<b>المرجع العلمي للمادة الفعالة</b>';
    html+='<div>تم العثور على تطابق نصي بين التعبير العلمي في سجل المنتج وسجل قاعدة المعرفة. هذا الربط يوثق مصدر الاسم فقط ولا يثبت الهوية السريرية للمستحضر.</div>';
    if(names.length)html+='<div><b>المكونات المرشحة في المصدر:</b> '+esc(names.join(' + '))+'</div>';
    if(verified.length){
     html+='<div><b>ملفات علمية موثقة:</b></div>';
     for(const x of verified.slice(0,8)){
      const sp=x.scientific_profile||{};
      html+='<div><b>'+esc(x.preferred_name||x.name_as_listed)+'</b>';
      for(const [label,key] of [['آلية العمل','mechanism_of_action'],['التأثير الفسيولوجي','physiological_effect'],['الديناميكا الدوائية','pharmacodynamics'],['الحركية الدوائية','pharmacokinetics'],['الاستخدام السريري','clinical_use']])if(sp[key])html+='<div><b>'+label+':</b> '+esc(sp[key])+'</div>';
      html+='</div>';
     }
    }else html+='<div><b>حالة التوثيق:</b> المكونات غير متحققة علمياً بعد؛ لا تعرضها المنصة كمواد فعالة مؤكدة.</div>';
    html+='<small>حالة قاعدة البيانات: '+esc(r.datasetStatus||'غير محددة')+' · ملفات علمية موثقة: '+esc(r.stats?.scientific_profiles_verified??0)+'</small>';
    node.innerHTML=html;
   }else if(r.status==='expression_not_linked'){
    node.innerHTML='<b>المرجع العلمي للمادة الفعالة</b><div>لم نعثر على تطابق حرفي للتعبير العلمي في قاعدة المعرفة. لن نستنتج مادة فعالة من اسم مشابه.</div><small>تأكد من الاسم والمادة الفعالة من العبوة.</small>';
   }else node.innerHTML='<b>المرجع العلمي للمادة الفعالة</b><div>لم يُطابق المنتج مع سجل محدد في كتالوج الأدوية. أدخل المادة الفعالة من العبوة لزيادة الدقة.</div>';
  }catch(e){node.innerHTML='<b>المرجع العلمي للمادة الفعالة</b><div>تعذر تحميل قاعدة المعرفة العلمية. تحقق من وجود nabd_scientific_knowledge.json بجوار index.html.</div>'}
 }
 const mo=new MutationObserver(()=>{
  const root=document.getElementById('medSheetCards');if(!root)return;
  root.querySelectorAll('.ms-item[data-id]').forEach(enrich);
 });
 mo.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});
 document.addEventListener('click',()=>setTimeout(()=>{const root=document.getElementById('medSheetCards');root?.querySelectorAll('.ms-item[data-id]').forEach(enrich)},100));
 window.addEventListener('load',()=>{load().catch(()=>{})});
})();
