(() => {
 const $=id=>document.getElementById(id), params=new URLSearchParams(location.search), slug=(params.get("slug")||"").toLowerCase();
 const form=$("source-search-form"), input=$("source-search-input"), grid=$("source-game-grid"), status=$("source-status"), count=$("source-count"), title=$("source-title"), desc=$("source-description"), pager=$("source-pagination");
 let page=1,total=0,limit=24,source=null,requestId=0,timer=null;
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function card(g){
  const cover=g.cover?'<img loading="lazy" decoding="async" src="'+esc(g.cover)+'" alt="'+esc(g.title)+'" onerror="this.remove()">':'<div class="cover-fallback">'+esc(g.title)+'</div>';
  const tags=(g.tags||[]).slice(0,8).map(t=>'<span class="game-tag">'+esc(t)+'</span>').join("");
  const files=(g.downloads||[]).length;
  return '<article class="game-card"><div class="cover-wrap">'+cover+'<span class="type-label">'+(g.game_type==="mobile"?"手机游戏":"PC 游戏")+'</span></div><div class="game-info"><div class="title-row"><h3>'+esc(g.title)+'</h3></div>'+(g.title_en?'<div class="game-en">'+esc(g.title_en)+'</div>':'')+(g.description?'<p class="game-description">'+esc(g.description.slice(0,180))+'</p>':'<p class="game-description">暂无完整介绍，打开详情查看已收录的资源信息。</p>')+'<div class="tag-list">'+tags+'</div><div class="card-actions"><a class="action-btn primary" href="/game.html?slug='+encodeURIComponent(g.slug)+'">完整游戏介绍</a>'+(files?'<a class="action-btn" href="/game.html?slug='+encodeURIComponent(g.slug)+'#routes">查看下载（'+files+'）</a>':'')+'</div></div></article>';
 }
 async function load(){
  const id=++requestId,q=input ? input.value.trim() : "";status.textContent="正在搜索 "+source.name+"…";grid.innerHTML='<div class="state-card">正在搜索…</div>';
  const p=new URLSearchParams({source:slug,q,page:String(page),limit:String(limit)});
  try{
   const res=await fetch("/api/search?"+p,{headers:{Accept:"application/json"}}),data=await res.json();
   if(id!==requestId)return;if(!res.ok)throw new Error(data.error||("HTTP "+res.status));
   const items=Array.isArray(data.items)?data.items:[];total=Number(data.total||0);count.textContent=total+" 款游戏";
   $("source-results-title").textContent=q?"“"+q+"”的搜索结果":"全部已收录游戏";
   status.textContent=source.name+" · 仅展示本站已建立索引的条目";
   grid.innerHTML=items.length?items.map(card).join(""):'<div class="state-card">没有找到匹配结果。可以更换关键词，或等待该资源站下一轮采集。</div>';
   const pages=Math.max(1,Math.ceil(total/limit));pager.hidden=pages<=1;$("source-page-label").textContent="第 "+page+" / "+pages+" 页";$("source-prev").disabled=page<=1;$("source-next").disabled=page>=pages;
  }catch(e){if(id!==requestId)return;status.textContent="资源站搜索暂不可用";grid.innerHTML='<div class="state-card">'+esc(e.message)+'</div>';}
 }
 async function init(){
  try{
   const res=await fetch("/api/sources"),data=await res.json();source=(data.items||[]).find(x=>x.slug===slug);
   if(!source)throw new Error("资源站不存在或已停用");
   title.textContent=source.name+" · 游戏资源";desc.textContent="在 "+source.name+" 的已收录目录中独立搜索，查看完整游戏介绍、资源版本与下载信息。";
   document.title=source.name+" · 游戏资源目录";load();
  }catch(e){title.textContent="资源站暂不可用";desc.textContent=e.message;status.textContent=e.message;grid.innerHTML='<div class="state-card">'+esc(e.message)+'</div>';}
 }
 if(form) form.addEventListener("submit",e=>{e.preventDefault();page=1;load()});
 if(input) input.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;load()},280)});
 $("source-prev").addEventListener("click",()=>{if(page>1){page--;load();window.scrollTo({top:350,behavior:"smooth"})}});
 $("source-next").addEventListener("click",()=>{page++;load();window.scrollTo({top:350,behavior:"smooth"})});
 init();
})();