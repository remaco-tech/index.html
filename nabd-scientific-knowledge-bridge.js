/* NABD FIT — Legacy medicine engine + scientific knowledge bridge
 * Preserves the original patient medication workflow and adds a permanent catalogue search.
 * Scientific candidates are never promoted to verified active ingredients.
 */
(()=>{
'use strict';
if(window.__NABD_SCIENTIFIC_BRIDGE__) return;
window.__NABD_SCIENTIFIC_BRIDGE__=true;
const C=window.nvCache||{upd:()=>{},get:()=>({})};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065Fـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ').trim();
let knowledge=null,knowledgePromise=null;
async function loadKnowledge(){
 if(knowledge)return knowledge;
 if(knowledgePromise)return knowledgePromise;
 knowledgePromise=(async()=>{const r=await fetch('./nabd_scientific_knowledge.json',{cache:'no-cache'});if(!r.ok)throw new Error('HTTP '+r.status);knowledge=await r.json();return knowledge})();
 try{return await knowledgePromise}catch(e){knowledgePromise=null;throw e}
}
function exactProduct(name){
 const all=window.nvDB?.search?.(name)||[];const q=norm(name);
 return all.find(p=>norm(p.commercial_name_en)===q||norm(p.commercial_name_ar)===q)||null;
}
window.nvScientificKnowledgeFor=async function(name){
 const [k]=await Promise.all([loadKnowledge(),window.nvDB?.load?.()]);
 const p=exactProduct(name);if(!p||!p.scientific_name)return {status:'no_scientific_expression',product:p};
 const ex=(k.source_expressions||[]).find(x=>norm(x.source_scientific_name)===norm(p.scientific_name));
 if(!ex)return {status:'expression_not_linked',product:p};
 const ids=new Set(ex.components||[]);
 const linked=(k.ingredients||[]).filter(i=>(i.linked_source_expression_ids||[]).includes(ex.expression_id));
 return {status:'catalogue_expression_linked',product:p,expression:ex,ingredients:linked,verifiedProfiles:(linked||[]).filter(i=>i.knowledge_status==='verified'&&i.scientific_profile)};
};
function ensureSearch(){
 const sheet=document.getElementById('medSheet'),head=sheet?.querySelector('.ms-head');
 if(!sheet||!head||sheet.querySelector('#nabdCatalogSearchWrap'))return;
 const wrap=document.createElement('div');wrap.id='nabdCatalogSearchWrap';wrap.innerHTML='<label for="nabdCatalogSearch">🔎 ابحث في قاعدة الأدوية المصرية</label><input id="nabdCatalogSearch" type="search" autocomplete="off" placeholder="اسم تجاري أو مادة فعالة…"><div id="nabdCatalogResults" aria-live="polite"></div>';
 head.insertAdjacentElement('afterend',wrap);
 const input=wrap.querySelector('#nabdCatalogSearch'),results=wrap.querySelector('#nabdCatalogResults');let timer=0,last='';
 input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(async()=>{
  const q=input.value.trim();last=q;if(!q){results.innerHTML='';return}
  results.innerHTML='<div class="nabd-cat-state">جارٍ البحث في قاعدة الأدوية…</div>';
  try{await window.nvDB.load();if(input.value.trim()!==last)return;const rows=window.nvDB.search(q).slice(0,18);
   results.innerHTML=rows.length?rows.map((p,i)=>'<button type="button" class="nabd-cat-result" data-index="'+i+'"><b dir="auto">'+esc(p.commercial_name_ar||p.commercial_name_en)+'</b><small dir="ltr">'+esc(p.commercial_name_en||'')+'</small><small>المادة المسجلة: '+esc(p.scientific_name||'غير مدونة في سجل المنتج')+' · '+esc(p.drug_class||'الفئة غير مدونة')+'</small></button>').join(''):'<div class="nabd-cat-state">لا توجد نتيجة مطابقة. جرّب الاسم العلمي أو أول جزء من الاسم التجاري.</div>';
   results._rows=rows;
  }catch(e){results.innerHTML='<div class="nabd-cat-state">تعذر تحميل قاعدة الأدوية. تأكد من رفع egyptian-drugs.json بجوار index.html.</div>'}
 },180)});
 results.addEventListener('click',e=>{const b=e.target.closest('[data-index]');if(!b)return;const p=results._rows?.[+b.dataset.index];if(!p)return;
  const name=p.commercial_name_en||p.commercial_name_ar||'';
  C.upd(name,{db:p,pm:null,en:null});
  const add=document.getElementById('medSheetNew');if(add)add.click();
  setTimeout(()=>{const f=document.getElementById('mfName');if(f){f.value=name;f.dispatchEvent(new Event('input',{bubbles:true}));f.dispatchEvent(new Event('change',{bubbles:true}));f.focus()}},100);
  results.innerHTML='<div class="nabd-cat-state">تم اختيار '+esc(name)+'؛ راجع الاسم والجرعة ثم احفظه في قائمة المريض.</div>';
 });
}
function attachScientificPanels(){
 const root=document.getElementById('medSheetCards');if(!root)return;
 root.querySelectorAll('.ms-item[data-id]').forEach(async item=>{
  const panel=item.querySelector('.med-inline-info');if(!panel||panel.style.display==='none'||panel.querySelector('[data-nabd-science]'))return;
  const id=item.dataset.id,med=(window.nabdMeds?.list?.()||[]).find(x=>String(x.id)===String(id));if(!med)return;
  panel.insertAdjacentHTML('beforeend','<div data-nabd-science class="nabd-science"><b>Scientific knowledge link</b><div>جارٍ مطابقة سجل المادة مع قاعدة المعرفة…</div></div>');
  const node=panel.querySelector('[data-nabd-science]');
  try{const s=await window.nvScientificKnowledgeFor(med.name);if(!node?.isConnected)return;
   if(s.status==='catalogue_expression_linked'){
    const names=(s.ingredients||[]).map(x=>x.preferred_name||x.name_as_listed).filter(Boolean);
    const verified=(s.verifiedProfiles||[]).map(x=>x.preferred_name||x.name_as_listed);
    node.innerHTML='<b>Scientific knowledge link</b><div>تم ربط التعبير العلمي المسجل في كتالوج المنتج بقاعدة المعرفة، وهذا يثبت ارتباط السجلين فقط ولا يثبت صحة المادة الفعالة سريرياً.</div>'+
     (names.length?'<div><b>Ingredient candidates:</b> '+esc(names.join(' + '))+'</div>':'')+
     '<div><b>Verification:</b> '+(verified.length?'Verified profiles available: '+esc(verified.join(', ')):'Not yet scientifically verified')+'</div>'+
     '<small>Dataset status: '+esc((knowledge||{}).dataset_status||'')+' · Verified scientific profiles: '+esc((knowledge?.statistics?.scientific_profiles_verified??0))+'</small>';
   }else node.innerHTML='<b>Scientific knowledge link</b><div>لا يوجد ربط علمي مطابق لهذا السجل في قاعدة المعرفة؛ لا نستنتج المادة من اسم مشابه.</div>';
  }catch(e){if(node)node.innerHTML='<b>Scientific knowledge link</b><div>تعذر تحميل قاعدة المعرفة العلمية. تحقق من nabd_scientific_knowledge.json.</div>'}
 });
}
const mo=new MutationObserver(()=>{ensureSearch();attachScientificPanels()});
mo.observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('click',()=>setTimeout(()=>{ensureSearch();attachScientificPanels()},80));
window.addEventListener('load',()=>{ensureSearch();loadKnowledge().catch(()=>{})});
})();
