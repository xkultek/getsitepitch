/* GetSitePitch workspace application — Supabase auth + Worker API */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://funwsaaunjywnamertvw.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_RRglSHhVIG0vxhzv_7Z6_A__CMA3moF';
  const WORKER_URL = 'https://sitepitch-api.getsitepitch.workers.dev';
  const $ = id => document.getElementById(id);
  const show = (id, yes) => $(id)?.classList.toggle('hidden', !yes);
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const supabase = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY);
  let session = null, authMode = 'signin', scans = [], proposals = [], currentReport = null, lines = [];
  const local = (key, fallback) => { try { return JSON.parse(localStorage.getItem('gsp_'+key)) ?? fallback; } catch { return fallback; } };
  const persist = (key, value) => localStorage.setItem('gsp_'+key, JSON.stringify(value));
  function toast(message) { const el=$('toast'); if(el){el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),3200);} }
  function authMessage(message, error=false) { const el=$('auth-message'); if(el){el.textContent=message;el.style.color=error?'#ff9296':'#4dcc91';} }
  function setAuthMode(mode) {
    authMode=mode;
    $('auth-title').innerHTML= mode==='signup'?'Create your <span class="orange">account.</span>':mode==='reset'?'Reset your <span class="orange">password.</span>':'Welcome <span class="orange">back.</span>';
    $('auth-subtitle').textContent=mode==='signup'?'Create an account to start finding client opportunities.':mode==='reset'?'Choose a new password for your account.':'Sign in to continue to your workspace.';
    show('auth-name-wrap',mode==='signup'); show('auth-password-wrap',mode!=='reset'); show('auth-confirm-wrap',mode==='reset');
    $('auth-password').required=mode!=='reset'; $('auth-new-password').required=mode==='reset';
    $('auth-submit').textContent=mode==='signup'?'Create account':mode==='reset'?'Update password':'Sign in';
    $('auth-links').style.display=mode==='reset'?'none':'flex';
    $('auth-forgot').style.display=mode==='signin'?'':'none';
    $('auth-switch').textContent=mode==='signup'?'Sign in':'Create account';
    authMessage('');
  }
  function setSignedIn(isIn) { document.body.classList.toggle('authenticated', Boolean(isIn)); show('auth-screen',!isIn); document.querySelector('.app-shell')?.classList.toggle('hidden',!isIn); }
  async function api(path, options={}) {
    if(!session?.access_token) throw new Error('Please sign in again.');
    const response=await fetch(WORKER_URL+path,{...options,headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,...(options.headers||{})}});
    const body=await response.json().catch(()=>({error:'The API returned an invalid response.'}));
    if(!response.ok) throw new Error(body.error||'Request failed ('+response.status+').');
    return body;
  }
  function setUsage(usage={}) {
    const used=Number(usage.used||0), limit=Number(usage.limit||3), pct=limit?Math.min(100,used/limit*100):0;
    if($('usage-bar')) $('usage-bar').style.width=pct+'%';
    if($('usage-text')) $('usage-text').textContent=used+' of '+limit+' scans used';
    if($('stat-scans')) $('stat-scans').textContent=used;
    if($('stat-credits')) $('stat-credits').textContent=usage.remaining ?? Math.max(0,limit-used);
  }
  async function refreshWorkspace() {
    try { const data=await api('/api/workspace'); scans=Array.isArray(data.scans)?data.scans:[]; renderScans(); setUsage(data.usage||{}); }
    catch(e) { toast(e.message); }
  }
  function navigate(page) {
    const valid=['dashboard','scan','report','scans','proposals','editor','branding','settings','pricing'];
    if(!valid.includes(page)) page='dashboard';
    document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-'+page));
    document.querySelectorAll('[data-page]').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
    const title=page==='dashboard'?'Overview':page.charAt(0).toUpperCase()+page.slice(1);
    if($('crumb')) $('crumb').innerHTML='Workspace <span>/</span> <b>'+safe(title)+'</b>';
    history.replaceState(null,'','#'+page);
    if(page==='scans') renderScans(); if(page==='proposals') renderProposals();
    $('sidebar')?.classList.remove('open');
  }
  document.addEventListener('click',e=>{
    const nav=e.target.closest('[data-page]'); if(nav){e.preventDefault();navigate(nav.dataset.page);return;}
    const link=e.target.closest('[data-page-link]'); if(link){e.preventDefault();navigate(link.dataset.pageLink);}
  });
  $('menu-toggle')?.addEventListener('click',()=>$('sidebar')?.classList.toggle('open'));
  $('auth-switch')?.addEventListener('click',()=>setAuthMode(authMode==='signup'?'signin':'signup'));
  $('auth-forgot')?.addEventListener('click',()=>setAuthMode('reset'));
  $('password-toggle')?.addEventListener('click',()=>{const p=$('auth-password');p.type=p.type==='password'?'text':'password';$('password-toggle').textContent=p.type==='password'?'Show':'Hide';});
  $('auth-form')?.addEventListener('submit',async e=>{
    e.preventDefault(); if(!supabase){authMessage('Authentication client failed to load. Refresh and try again.',true);return;}
    const email=$('auth-email').value.trim(), password=$('auth-password').value;
    $('auth-submit').disabled=true; authMessage('Please wait…');
    try {
      let result;
      if(authMode==='signup') result=await supabase.auth.signUp({email,password,options:{data:{full_name:$('auth-name').value.trim()}}});
      else if(authMode==='reset') result=await supabase.auth.updateUser({password:$('auth-new-password').value});
      else result=await supabase.auth.signInWithPassword({email,password});
      if(result.error) throw result.error;
      if(authMode==='signup'&&!result.data.session) authMessage('Account created. Check your email to confirm your address, then sign in.');
      else if(authMode==='reset') {authMessage('Password updated. Please sign in.');setAuthMode('signin');}
      else {session=result.data.session;setSignedIn(true);await refreshWorkspace();}
    } catch(err){authMessage(err.message||'Authentication failed.',true);}
    finally{$('auth-submit').disabled=false;}
  });
  $('signout-btn')?.addEventListener('click',async()=>{await supabase?.auth.signOut();session=null;setSignedIn(false);});
  function renderScans() {
    const rows=scans.map(s=>{const report=s.report||s;const url=report.url||s.url||'';const score=report.score??'—';return '<tr><td><b class="domain">'+safe(new URL(url||'https://unknown.invalid').hostname)+'</b><div class="subdomain">'+safe(url)+'</div></td><td><b class="score">'+safe(score)+'</b></td><td>'+safe(report.issues?.length??0)+'</td><td>'+safe(s.created_at?new Date(s.created_at).toLocaleDateString():'—')+'</td><td><button class="btn btn-outline btn-small" data-open-scan="'+safe(s.id||'')+'">View</button></td></tr>';}).join('');
    if($('scans-table')) $('scans-table').innerHTML=rows||'<tr><td colspan="5" class="empty-cell">No scans yet. Run your first website scan.</td></tr>';
    if($('recent-table')) $('recent-table').innerHTML=rows||'<tr><td colspan="5" class="empty-cell">Your recent scans will appear here.</td></tr>';
    if($('stat-reports')) $('stat-reports').textContent=scans.length;
  }
  document.addEventListener('click',e=>{const b=e.target.closest('[data-open-scan]');if(!b)return;const item=scans.find(s=>String(s.id)===b.dataset.openScan);if(item){currentReport=item.report||item;renderReport(currentReport);navigate('report');}});
  async function runScan(value) {
    const input=$('scan-url'); let url=(value||input?.value||'').trim();
    if(!url) return;
    try {const parsed=new URL(/^https?:\/\//i.test(url)?url:'https://'+url);if(!['http:','https:'].includes(parsed.protocol))throw new Error('Only HTTP and HTTPS websites are supported.');url=parsed.href;}
    catch(e){$('scan-error').textContent=e.message||'Enter a valid website URL.';show('scan-error',true);return;}
    show('scan-error',false);show('scan-progress',true);$('scan-submit')&&($('scan-submit').disabled=true);
    try {const data=await api('/api/scan',{method:'POST',body:JSON.stringify({url})});currentReport=data.report;setUsage(data.usage);renderReport(data.report);navigate('report');await refreshWorkspace();}
    catch(e){$('scan-error').textContent=e.message;show('scan-error',true);toast(e.message);}
    finally{show('scan-progress',false);$('scan-submit')&&($('scan-submit').disabled=false);}
  }
  $('scan-form')?.addEventListener('submit',e=>{e.preventDefault();runScan();});
  $('quick-scan-form')?.addEventListener('submit',e=>{e.preventDefault();$('scan-url').value=$('quick-url').value;navigate('scan');runScan($('quick-url').value);});
  function renderReport(r) {
    const issues=(r.issues||[]).map(i=>'<div class="issue"><div class="issue-head"><b>'+safe(i.title)+'</b><span class="severity '+safe(i.severity)+'">'+safe(i.severity)+'</span></div><p>'+safe(i.impact||i.description||'')+'</p><div class="evidence">'+safe(i.evidence||'Evidence recorded during the page scan.')+'</div><p class="recommendation">'+safe(i.recommendation||'Review and improve this area.')+'</p></div>').join('');
    const cats=r.categoryScores||{};
    $('report-content').innerHTML='<div class="report-top"><div><div class="eyebrow">WEBSITE OPPORTUNITY REPORT</div><h1>Scan <span class="orange">complete.</span></h1><div class="report-domain">'+safe(r.url)+'</div></div><div class="report-actions"><button class="btn btn-primary" id="report-proposal">Create proposal →</button><button class="btn btn-outline" onclick="window.print()">Print report</button></div></div><div class="report-hero"><div class="score-panel"><small>OPPORTUNITY SCORE</small><div class="score-ring" style="--score:'+Math.max(0,Math.min(100,Number(r.score)||0))+'%"><strong>'+safe(r.score)+'</strong></div><small>Prioritization indicator</small></div><div class="report-summary"><h3>Summary</h3><p>'+safe(r.summary||'Scan completed.')+'</p></div></div><div class="category-grid">'+Object.entries(cats).map(([k,v])=>'<div class="category-card"><small>'+safe(k.toUpperCase())+'</small><b>'+(v==null?'N/A':safe(v))+'</b></div>').join('')+'</div><div class="report-section"><h3>Detected opportunities ('+(r.issues||[]).length+')</h3>'+(issues||'<p class="muted">No issues were detected in the inspected signals.</p>')+'</div>';
    $('report-proposal')?.addEventListener('click',()=>{startProposal(r);navigate('editor');});
  }
  function startProposal(report=null) {
    const r=report||currentReport; lines=(r?.issues||[]).slice(0,8).map(i=>({name:i.recommended_service||i.title||'Website improvement',price:0,qty:1}));
    if(!lines.length) lines=[{name:'Website improvement services',price:0,qty:1}];
    $('client-website').value=r?.url||''; $('proposal-title').value='Website Improvement Proposal'; renderLines();
  }
  function renderLines() {
    $('line-items').innerHTML=lines.map((l,i)=>'<div class="line-item"><label>Deliverable<input data-line-name="'+i+'" value="'+safe(l.name)+'"></label><label>Qty<input type="number" min="1" data-line-qty="'+i+'" value="'+Number(l.qty||1)+'"></label><label>Price<input type="number" min="0" step="0.01" data-line-price="'+i+'" value="'+Number(l.price||0)+'"></label><button class="remove-line" type="button" data-remove-line="'+i+'">×</button></div>').join('');
    updateTotal();
  }
  function updateTotal(){const total=lines.reduce((s,l)=>s+(Number(l.price)||0)*(Number(l.qty)||1),0);const cur=$('currency')?.value||'INR';const symbol={INR:'₹',USD:'$',EUR:'€',GBP:'£',AED:'AED ',CAD:'CA$',AUD:'A$'}[cur]||'';$('proposal-subtotal').textContent=symbol+total.toFixed(2);$('proposal-total').textContent=symbol+total.toFixed(2);}
  $('add-line')?.addEventListener('click',()=>{lines.push({name:'New deliverable',price:0,qty:1});renderLines();});
  $('line-items')?.addEventListener('input',e=>{const el=e.target;for(const [attr,key] of [['data-line-name','name'],['data-line-qty','qty'],['data-line-price','price']])if(el.hasAttribute(attr)){lines[Number(el.getAttribute(attr))][key]=key==='name'?el.value:Number(el.value);updateTotal();}});
  $('line-items')?.addEventListener('click',e=>{const b=e.target.closest('[data-remove-line]');if(b){lines.splice(Number(b.dataset.removeLine),1);renderLines();}});
  $('currency')?.addEventListener('change',updateTotal);
  $('new-proposal-empty')?.addEventListener('click',()=>{startProposal();navigate('editor');});
  $('proposal-form')?.addEventListener('submit',e=>{e.preventDefault();const p={id:Date.now(),client:$('client-name').value,title:$('proposal-title').value,website:$('client-website').value,intro:$('proposal-intro').value,lines,timeline:$('timeline').value,currency:$('currency').value,terms:$('payment-terms').value,validity:$('validity').value,total:lines.reduce((s,l)=>s+(Number(l.price)||0)*(Number(l.qty)||1),0),created_at:new Date().toISOString()};proposals=local('proposals',[]);proposals.unshift(p);persist('proposals',proposals);toast('Proposal saved on this device.');navigate('proposals');});
  $('preview-proposal')?.addEventListener('click',()=>window.print());
  function renderProposals(){proposals=local('proposals',[]);$('proposal-list').innerHTML=proposals.map(p=>'<article class="proposal-card"><h3>'+safe(p.title)+'</h3><p>'+safe(p.client||'Unnamed client')+' · '+safe(p.website)+'</p><div class="proposal-amount">'+safe(p.currency)+' '+Number(p.total||0).toFixed(2)+'</div><button class="btn btn-outline btn-small" data-print-proposal="'+p.id+'">Print / PDF</button></article>').join('')||'<p class="muted">No proposals yet. Create one from a scan report.</p>';if($('stat-proposals'))$('stat-proposals').textContent=proposals.length;}
  document.addEventListener('click',e=>{const b=e.target.closest('[data-print-proposal]');if(b){const p=proposals.find(x=>String(x.id)===b.dataset.printProposal);if(p){const w=window.open('','_blank');if(w){w.document.write('<title>'+safe(p.title)+'</title><h1>'+safe(p.title)+'</h1><p>'+safe(p.client)+'</p><p>'+safe(p.intro)+'</p><ul>'+p.lines.map(l=>'<li>'+safe(l.name)+' — '+Number(l.qty)*Number(l.price)+'</li>').join('')+'</ul><p>Total: '+Number(p.total).toFixed(2)+' '+safe(p.currency)+'</p><p>'+safe(p.terms)+'</p>');w.document.close();w.print();}}}});
  $('branding-form')?.addEventListener('submit',e=>{e.preventDefault();persist('branding',{name:$('brand-name').value,email:$('brand-email').value,phone:$('brand-phone').value,website:$('brand-website').value,color:$('brand-color').value,address:$('brand-address').value});$('brand-saved').textContent='Saved on this device.';});
  const brand=local('branding',{});for(const [id,key] of [['brand-name','name'],['brand-email','email'],['brand-phone','phone'],['brand-website','website'],['brand-color','color'],['brand-address','address']])if(brand[key]&&$(id))$(id).value=brand[key];
  $('api-url')&&( $('api-url').value=WORKER_URL, $('api-url').disabled=true );
  $('save-api')?.addEventListener('click',()=>{toast('The API endpoint is managed by this release.');});
  $('clear-data')?.addEventListener('click',()=>{if(confirm('Clear locally saved proposals and branding on this device?')){localStorage.removeItem('gsp_proposals');localStorage.removeItem('gsp_branding');renderProposals();toast('Local proposal and branding data cleared.');}});
  $('pro-interest')?.addEventListener('click',()=>toast('Paid checkout is not enabled yet. No payment has been taken.'));
  $('lifetime-interest')?.addEventListener('click',()=>toast('Paid checkout is not enabled yet. No payment has been taken.'));
  async function init(){
    if(!supabase){setAuthMode('signin');setSignedIn(false);authMessage('Supabase client unavailable. Check your connection and refresh.',true);return;}
    const {data}=await supabase.auth.getSession();session=data.session;
    setSignedIn(Boolean(session));
    if(session){$('user-email').textContent=session.user.email||'Signed in';$('user-avatar').textContent=(session.user.email||'G').charAt(0).toUpperCase();await refreshWorkspace();}
    const initial=location.hash.replace('#','');if(session&&initial)navigate(initial==='home'?'dashboard':initial);
    supabase.auth.onAuthStateChange((_event,newSession)=>{session=newSession;setSignedIn(Boolean(session));if(session){$('user-email').textContent=session.user.email||'Signed in';refreshWorkspace();}});
    if($('quick-url')&&initial==='scan')navigate('scan');
  }
  setAuthMode('signin'); setSignedIn(false); init();
})();