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
  let session = null, authMode = 'signin', scans = [], proposals = [], currentReport = null, lines = [], passwordRecovery = false;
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
    const plan=String(usage.plan||'free').toLowerCase();
    const planLabel=plan==='pro_inr'?'PRO':plan==='lifetime_inr'?'LIFETIME':'FREE';
    const planTop=document.querySelector('.plan-top span:first-child');
    if(planTop) planTop.textContent=planLabel+' PLAN';
    const planPill=document.querySelector('.plan-top .pill');
    if(planPill) planPill.textContent=plan==='pro_inr'?'30 scans / 30 days':plan==='lifetime_inr'?'100 lifetime scans':'3 scans / month';
  }
  async function refreshWorkspace() {
    try { const data=await api('/api/workspace'); scans=Array.isArray(data.scans)?data.scans:[]; renderScans(); setUsage(data.usage||{}); }
    catch(e) { toast(e.message); }
  }
  function navigate(page) {
    const valid=['dashboard','scan','report','scans','proposals','editor','branding','settings','pricing','analytics'];
    if(!valid.includes(page)) page='dashboard';
    document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-'+page));
    document.querySelectorAll('[data-page]').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
    const title=page==='dashboard'?'Overview':page.charAt(0).toUpperCase()+page.slice(1);
    if($('crumb')) $('crumb').innerHTML='Workspace <span>/</span> <b>'+safe(title)+'</b>';
    history.replaceState(null,'','#'+page);
    if(page==='scans') renderScans(); if(page==='proposals') renderProposals(); if(page==='analytics'){googleDefaultDates();googleLoadStatus();}
    $('sidebar')?.classList.remove('open');
  }
  document.addEventListener('click',e=>{
    const nav=e.target.closest('[data-page]'); if(nav){e.preventDefault();navigate(nav.dataset.page);return;}
    const link=e.target.closest('[data-page-link]'); if(link){e.preventDefault();navigate(link.dataset.pageLink);}
  });
  $('menu-toggle')?.addEventListener('click',()=>$('sidebar')?.classList.toggle('open'));
  $('auth-switch')?.addEventListener('click',()=>setAuthMode(authMode==='signup'?'signin':'signup'));
  $('auth-forgot')?.addEventListener('click',async()=>{
    const email=$('auth-email').value.trim();
    if(!email){authMessage('Enter your email address first, then choose Forgot password.',true);$('auth-email').focus();return;}
    if(!supabase){authMessage('Authentication client is unavailable. Refresh and try again.',true);return;}
    const button=$('auth-forgot');button.disabled=true;authMessage('Sending password reset link…');
    try{
      const result=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
      if(result.error)throw result.error;
      authMessage('If an account exists for this address, a password reset link has been sent. Check your inbox.');
    }catch(error){authMessage(error.message||'Unable to send the reset link. Please try again.',true);}
    finally{button.disabled=false;}
  });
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
      else if(authMode==='reset') {
        await supabase.auth.signOut();session=null;setSignedIn(false);setAuthMode('signin');
        authMessage('Password updated successfully. Sign in with your new password.');
      }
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
    try {const data=await api('/api/scan',{method:'POST',body:JSON.stringify({url})});currentReport={...data.report,scannedAt:data.scannedAt,scannerVersion:data.scannerVersion};setUsage(data.usage);renderReport(currentReport);navigate('report');await refreshWorkspace();}
    catch(e){$('scan-error').textContent=e.message;show('scan-error',true);toast(e.message);}
    finally{show('scan-progress',false);$('scan-submit')&&($('scan-submit').disabled=false);}
  }
  $('scan-form')?.addEventListener('submit',e=>{e.preventDefault();runScan();});
  $('quick-scan-form')?.addEventListener('submit',e=>{e.preventDefault();$('scan-url').value=$('quick-url').value;navigate('scan');runScan($('quick-url').value);});
  function renderReport(r) {
    const issues=Array.isArray(r.issues)?r.issues:[];
    const cats=r.categoryScores||{};
    const metrics=r.metrics||{};
    const counts={critical:0,high:0,medium:0,low:0};
    issues.forEach(i=>{const s=String(i.severity||'low').toLowerCase();if(counts[s]!==undefined)counts[s]++;});
    const score=Number.isFinite(Number(r.score))?Math.max(0,Math.min(100,Number(r.score))):null;
    const scoreLabel=score===null?'Not scored':score>=90?'Strong':score>=75?'Good':score>=55?'Needs improvement':'Priority attention';
    const date=new Date(r.scannedAt||r.createdAt||Date.now()).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    const categoryNames={performance:'Performance',seo:'SEO',mobile:'Mobile experience',conversion:'Lead conversion',trust:'Trust & security'};
    const categoryCards=Object.entries(categoryNames).map(([key,label])=>{
      const value=cats[key];
      const note=value==null?'Not measured in this scan':value>=90?'Strong signal':value>=70?'Room to improve':'Needs attention';
      return '<article class="audit-score-card"><span>'+safe(label)+'</span><strong>'+(value==null?'—':safe(value)+'/100')+'</strong><small>'+note+'</small></article>';
    }).join('');
    const findingCards=issues.map((i,index)=>{
      const severity=String(i.severity||'low').toLowerCase();
      const evidence=i.evidence||'No additional raw evidence was returned for this finding.';
      const explanation=i.explanation||i.impact||i.description||'This signal may affect how visitors or search engines understand and use this page.';
      const recommendation=i.recommendation||'Review this area and validate the change after implementation.';
      const service=i.service||i.recommended_service||'Website improvement';
      return '<article class="audit-finding"><div class="audit-finding-top"><div><span class="audit-index">FINDING '+String(index+1).padStart(2,'0')+'</span><h3>'+safe(i.title||'Website improvement opportunity')+'</h3></div><span class="severity '+safe(severity)+'">'+safe(severity)+'</span></div><div class="audit-finding-grid"><div><span class="audit-label">WHAT WE FOUND</span><p>'+safe(explanation)+'</p></div><div><span class="audit-label">EVIDENCE</span><pre>'+safe(evidence)+'</pre></div></div><div class="audit-recommendation"><span class="audit-label">RECOMMENDED FIX</span><p>'+safe(recommendation)+'</p><small>Potential service: '+safe(service)+'</small></div></article>';
    }).join('');
    const priority=issues.slice().sort((a,b)=>({critical:0,high:1,medium:2,low:3}[String(a.severity||'low').toLowerCase()]??4)-({critical:0,high:1,medium:2,low:3}[String(b.severity||'low').toLowerCase()]??4));
    const actionPlan=priority.slice(0,6).map((i,n)=>'<li><b>'+safe(i.title||'Improvement')+'</b><span>'+safe(i.recommendation||i.explanation||'Review this item.')+'</span></li>').join('');
    const pageSpeed=metrics.pageSpeed||null;
    const metricRows=[
      ['Page title',metrics.title||'Not detected'],
      ['Meta description',metrics.description||'Not detected'],
      ['H1 headings',metrics.h1Count??'—'],
      ['H2 headings',metrics.h2Count??'—'],
      ['Images inspected',metrics.images??'—'],
      ['Images missing alt',metrics.imagesMissingAlt??'—'],
      ['Links detected',metrics.links??'—'],
      ['HTML forms',metrics.forms??'—'],
      ['Phone links',metrics.phoneLinks??'—'],
      ['Email links',metrics.emailLinks??'—'],
      ['WhatsApp detected',metrics.whatsapp?'Yes':'No'],
      ['HTTPS',metrics.https?'Enabled':'Not detected'],
      ['Viewport tag',metrics.viewport?'Present':'Not detected'],
      ['Canonical tag',metrics.canonical?'Present':'Not detected'],
      ['Structured data',metrics.jsonld?'Present':'Not detected'],
      ['Open Graph title',metrics.openGraph?'Present':'Not detected']
    ];
    const metricTable=metricRows.map(([k,v])=>'<tr><th>'+safe(k)+'</th><td>'+safe(v)+'</td></tr>').join('');
    const pageSpeedHtml=pageSpeed?'<div class="audit-section"><div class="audit-section-heading"><span>LIGHTHOUSE PERFORMANCE</span><h2>Performance snapshot</h2><p>Google PageSpeed Insights data returned for this scan.</p></div><div class="audit-score-grid">'+[['Desktop',pageSpeed.desktop?.performance],['Mobile',pageSpeed.mobile?.performance],['Accessibility',pageSpeed.accessibility],['Best practices',pageSpeed.bestPractices],['SEO',pageSpeed.seo]].map(([k,v])=>'<div class="audit-score-card"><span>'+k+'</span><strong>'+(v==null?'—':v+'/100')+'</strong></div>').join('')+'</div><p class="audit-footnote">Core Web Vitals: LCP '+safe(pageSpeed.lcp||'Unavailable')+' · FCP '+safe(pageSpeed.fcp||'Unavailable')+' · CLS '+safe(pageSpeed.cls||'Unavailable')+' · TBT '+safe(pageSpeed.tbt||'Unavailable')+'</p></div>':'<div class="audit-notice"><b>Performance was not measured.</b><p>PageSpeed Insights is not configured for this deployment. No performance score is assumed or included in the overall health calculation.</p></div>';
    const completeness=metrics.scanCompleteness==='partial'?'Partial HTML response':'HTML response inspected';
    $('report-content').innerHTML=
      '<div class="audit-report">'+
      '<header class="audit-cover"><div class="audit-brand"><span class="brand-mark">G</span><span>Get<span class="orange">SitePitch</span><small>BY XKULTEK · WEBSITE INTELLIGENCE</small></span></div><div class="audit-cover-tag">WEBSITE AUDIT REPORT</div><h1>Website health<br><span class="orange">assessment.</span></h1><p class="audit-url">'+safe(r.url)+'</p><div class="audit-cover-meta"><span>Generated '+safe(date)+'</span><span>'+safe(completeness)+'</span><span>Scanner v'+safe(r.scannerVersion||'0.4.0')+'</span></div></header>'+
      '<div class="audit-toolbar no-print"><button class="btn btn-primary" id="report-proposal">Build a proposal from findings →</button><button class="btn btn-outline" id="report-print">Export / Print PDF</button></div>'+
      '<section class="audit-executive"><div class="audit-score-large"><span>WEBSITE HEALTH SCORE</span><strong>'+(score===null?'—':score)+'</strong><small>/ 100 · '+scoreLabel+'</small></div><div class="audit-executive-copy"><span class="audit-label">EXECUTIVE SUMMARY</span><h2>'+(issues.length?issues.length+' improvement opportunities identified':'No issues detected in inspected signals')+'</h2><p>'+safe(r.summary||'The scan reviewed publicly available HTML signals for this page.')+'</p><p class="audit-caveat">This score reflects only the checks listed in this report. It is not a Google ranking, conversion forecast, security certification or full-site audit.</p></div></section>'+
      '<section class="audit-section"><div class="audit-section-heading"><span>01 · SCORECARD</span><h2>How the website performed</h2><p>Unavailable checks are shown as not measured rather than treated as passing.</p></div><div class="audit-score-grid">'+categoryCards+'</div></section>'+
      '<section class="audit-section"><div class="audit-section-heading"><span>02 · PRIORITY OVERVIEW</span><h2>Issues requiring attention</h2></div><div class="audit-count-grid"><div><b>'+issues.length+'</b><span>Total findings</span></div><div class="critical"><b>'+counts.critical+'</b><span>Critical</span></div><div class="high"><b>'+counts.high+'</b><span>High</span></div><div class="medium"><b>'+counts.medium+'</b><span>Medium</span></div><div class="low"><b>'+counts.low+'</b><span>Low</span></div></div></section>'+
      '<section class="audit-section"><div class="audit-section-heading"><span>03 · RECOMMENDED ROADMAP</span><h2>What to fix first</h2><p>Prioritized by severity. Confirm business relevance before implementation.</p></div>'+(actionPlan?'<ol class="audit-action-plan">'+actionPlan+'</ol>':'<p>No action items were generated from the inspected signals.</p>')+'</section>'+
      '<section class="audit-section"><div class="audit-section-heading"><span>04 · FINDINGS & EVIDENCE</span><h2>Detailed audit findings</h2><p>Each item includes the observed signal, why it matters and a practical recommendation.</p></div>'+(findingCards||'<div class="audit-notice">No issues were detected in the checks performed. This does not guarantee the website has no issues outside the scan scope.</div>')+'</section>'+
      '<section class="audit-section"><div class="audit-section-heading"><span>05 · TECHNICAL SNAPSHOT</span><h2>Signals inspected</h2><p>Values below are extracted from the fetched page HTML and response headers.</p></div><div class="audit-metrics-wrap"><table class="audit-metrics">'+metricTable+'</table></div></section>'+
      pageSpeedHtml+
      '<footer class="audit-footer"><b>GetSitePitch <span class="orange">by XKULTEK</span></b><p>Prepared from publicly accessible page data. This report is an automated first-pass assessment, not a substitute for manual QA, analytics review, a full crawl or specialist security testing.</p><span>'+safe(r.url)+' · '+safe(date)+'</span></footer></div>';
    $('report-proposal')?.addEventListener('click',()=>{startProposal(r);navigate('editor');});
    $('report-print')?.addEventListener('click',()=>window.print());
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
  async function buyPlan(planCode) {
    try {
      if(!session?.user) throw new Error('Sign in before purchasing a plan.');
      if(!window.Razorpay) {
        await new Promise((resolve,reject)=>{
          const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';
          script.onload=resolve;script.onerror=()=>reject(new Error('Unable to load secure checkout. Check your connection.'));
          document.head.appendChild(script);
        });
      }
      const order=await api('/api/razorpay/order',{method:'POST',body:JSON.stringify({plan_code:planCode})});
      const checkout=new window.Razorpay({
        key:order.key_id,amount:order.amount,currency:order.currency,name:order.name,
        description:order.description,order_id:order.order_id,
        prefill:{email:session.user.email||''},
        theme:{color:'#ff762e'},
        modal:{ondismiss:()=>toast('Checkout closed. No plan was activated.')},
        handler:async response=>{
          try {
            await api('/api/razorpay/verify',{method:'POST',body:JSON.stringify(response)});
            toast('Payment verified. Your plan is now active.');
            await refreshWorkspace();
            navigate('dashboard');
          } catch(error) {
            toast(error.message||'Payment confirmation is pending. Contact support with your payment ID.');
          }
        }
      });
      checkout.on('payment.failed',response=>toast(response.error?.description||'Payment failed. No plan was activated.'));
      checkout.open();
    } catch(error) { toast(error.message||'Unable to start payment.'); }
  }
  $('pro-interest')?.addEventListener('click',()=>buyPlan('pro_inr'));
  $('lifetime-interest')?.addEventListener('click',()=>buyPlan('lifetime_inr'));

  // Optional Google Search Console + GA4 workspace.
  function googleDefaultDates(){const end=new Date();end.setDate(end.getDate()-3);const start=new Date(end);start.setDate(start.getDate()-27);const pe=new Date(start);pe.setDate(pe.getDate()-1);const ps=new Date(pe);ps.setDate(ps.getDate()-27);const fmt=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");for(const [id,d] of [["google-current-start",start],["google-current-end",end],["google-previous-start",ps],["google-previous-end",pe]])if($(id)&&!$(id).value)$(id).value=fmt(d);}
  async function googleLoadStatus(){if(!session)return;try{const s=await api("/api/google/status");if(!s.connected){$("google-connection-status").textContent="Not connected";$("google-connection-status").classList.remove("connected");show("google-connect",true);show("google-disconnect",false);show("google-property-panel",false);show("google-report-panel",false);return;} $("google-connection-status").textContent="Connected · "+(s.email||"Google account");$("google-connection-status").classList.add("connected");show("google-connect",false);show("google-disconnect",true);show("google-property-panel",true);await googleLoadProperties();}catch(e){const n=$("google-config-note");n.textContent=e.message;show("google-config-note",true);if(e.message.includes("Connect a Google")){$("google-connection-status").textContent="Not connected";show("google-connect",true);show("google-disconnect",false);}}}
  async function googleLoadProperties(){try{const p=await api("/api/google/properties");const g=$("google-gsc-property"),a=$("google-ga4-property");g.innerHTML='<option value="">Choose a Search Console property</option>'+p.searchConsole.map(x=>'<option value="'+safe(x.siteUrl)+'">'+safe(x.siteUrl)+'</option>').join("");a.innerHTML='<option value="">Choose a GA4 property</option>'+p.analytics.map(x=>'<option value="'+safe(x.id)+'">'+safe(x.displayName)+' · '+safe(x.id)+'</option>').join("");g.value=p.selected.searchConsoleSite||"";a.value=p.selected.analyticsProperty||"";show("google-report-panel",Boolean(g.value&&a.value));if(!p.searchConsole.length||!p.analytics.length){$("google-config-note").textContent="Connected, but no accessible Search Console site or GA4 property was found. Add this Google account to both products, then refresh.";show("google-config-note",true);}}catch(e){$("google-config-note").textContent=e.message;show("google-config-note",true);}}
  $("google-connect")?.addEventListener("click",async()=>{try{const d=await api("/api/google/connect",{method:"POST",body:"{}"});location.href=d.authorization_url;}catch(e){$("google-config-note").textContent=e.message;show("google-config-note",true);}});
  $("google-disconnect")?.addEventListener("click",async()=>{if(!confirm("Disconnect this Google account from GetSitePitch?"))return;try{await api("/api/google/disconnect",{method:"POST",body:"{}"});show("google-property-panel",false);show("google-report-panel",false);$("google-connection-status").textContent="Not connected";$("google-connection-status").classList.remove("connected");show("google-connect",true);show("google-disconnect",false);toast("Google account disconnected.");}catch(e){toast(e.message);}});
  $("google-refresh-properties")?.addEventListener("click",googleLoadProperties);
  $("google-save-properties")?.addEventListener("click",async()=>{try{await api("/api/google/select",{method:"POST",body:JSON.stringify({searchConsoleSite:$("google-gsc-property").value,analyticsProperty:$("google-ga4-property").value})});$("google-property-note").textContent="Properties saved.";show("google-report-panel",true);}catch(e){$("google-property-note").textContent=e.message;}});
  const fmtGoogle=n=>Number(n||0).toLocaleString(undefined,{maximumFractionDigits:2});
  function googleDelta(now,old){const d=Number(now||0)-Number(old||0),p=Number(old)?d/Number(old)*100:(Number(now)?100:0);return '<em class="'+(d>0?"up":d<0?"down":"")+'">'+(d>0?"▲ ":d<0?"▼ ":"")+Math.abs(p).toFixed(1)+'% vs previous</em>';}
  function googleTable(title,data,heads){return '<div class="google-data-block"><h3>'+title+'</h3><div style="overflow:auto"><table class="google-data-table"><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join("")+'</tr></thead><tbody>'+((data.rows||[]).slice(0,10).map(r=>'<tr><td>'+safe(r.dimension)+'</td>'+r.metrics.map(v=>'<td>'+fmtGoogle(v)+'</td>').join("")+'</tr>').join("")||'<tr><td colspan="'+heads.length+'">No data returned.</td></tr>')+'</tbody></table></div></div>';}
  function googleRenderReport(d){const g=d.report.searchConsole,a=d.report.analytics;const card=(name,n,o,suffix="")=>'<article class="google-metric"><small>'+name+'</small><strong>'+fmtGoogle(n)+suffix+'</strong>'+googleDelta(n,o)+'</article>';const gCards=card("Search clicks",g.current.clicks,g.previous.clicks)+card("Impressions",g.current.impressions,g.previous.impressions)+card("Average CTR",g.current.ctr*100,g.previous.ctr*100,"%")+card("Average position",g.current.position,g.previous.position);const names=["totalUsers","sessions","engagedSessions","engagementRate","screenPageViews","conversions"],labels=["Total users","Sessions","Engaged sessions","Engagement rate","Page views","Conversions"];const aCards=names.map((k,i)=>card(labels[i],a.current[k],a.previous[k],k==="engagementRate"?"%":"")).join("");$("google-report-results").innerHTML='<div class="google-results-heading"><div><span class="google-kicker">01 · ORGANIC SEARCH</span><h2>Google Search Console</h2><p class="muted">'+safe(d.site)+'</p></div></div><div class="google-results-grid">'+gCards+'</div><div class="google-data-columns">'+googleTable("Daily search trend",g.daily,["Date","Clicks","Impressions","CTR %","Position"])+googleTable("Top search queries",g.topQueries,["Query","Clicks","Impressions","CTR %","Position"])+googleTable("Top pages",g.topPages,["Page","Clicks","Impressions","CTR %","Position"])+'</div><div class="google-results-heading"><div><span class="google-kicker">02 · WEBSITE AUDIENCE</span><h2>Google Analytics 4</h2><p class="muted">Property '+safe(d.property)+'</p></div></div><div class="google-results-grid">'+aCards+'</div><div class="google-data-columns">'+googleTable("Daily audience trend",a.daily,["Date","Users","Sessions"])+googleTable("Traffic channels",a.channels,["Channel","Sessions","Users"])+googleTable("Landing pages",a.landingPages,["Landing page","Sessions","Users","Conversions"])+'</div><div class="google-results-heading"><div><span class="google-kicker">03 · REPORT</span><h2>Combined performance overview</h2></div><button class="btn btn-outline" id="google-print-report">Export combined report / PDF</button></div>';$("google-print-report")?.addEventListener("click",()=>window.print());}
  $("google-run-report")?.addEventListener("click",async()=>{const err=$("google-report-error");show("google-report-error",false);const current={start:$("google-current-start").value,end:$("google-current-end").value},previous={start:$("google-previous-start").value,end:$("google-previous-end").value};if(!current.start||!current.end||!previous.start||!previous.end||current.start>current.end||previous.start>previous.end){err.textContent="Choose valid start and end dates for both periods.";show("google-report-error",true);return;}const b=$("google-run-report");b.disabled=true;b.textContent="Generating…";try{const d=await api("/api/google/report",{method:"POST",body:JSON.stringify({current,previous})});googleRenderReport(d);}catch(e){err.textContent=e.message;show("google-report-error",true);}finally{b.disabled=false;b.textContent="Generate overview →";}});
  async function init(){

    if(!supabase){setAuthMode('signin');setSignedIn(false);authMessage('Supabase client unavailable. Check your connection and refresh.',true);return;}
    supabase.auth.onAuthStateChange((event,newSession)=>{
      session=newSession;
      if(event==='PASSWORD_RECOVERY'){
        passwordRecovery=true;
        $('auth-email').value=newSession?.user?.email||$('auth-email').value;
        setSignedIn(false);setAuthMode('reset');
        authMessage('Choose a new password for your account.');
        return;
      }
      setSignedIn(Boolean(session));
      if(session){$('user-email').textContent=session.user.email||'Signed in';refreshWorkspace();}
    });
    const {data}=await supabase.auth.getSession();session=data.session;const q=new URLSearchParams(location.search);const gc=q.get('google_connected'),ge=q.get('google_error');if(gc||ge){history.replaceState(null,'',location.pathname+'#analytics');if(ge){$('google-config-note').textContent=ge;show('google-config-note',true);}}
    setSignedIn(passwordRecovery?false:Boolean(session));
    if(passwordRecovery){setAuthMode('reset');authMessage('Choose a new password for your account.');}
    if(session&&!passwordRecovery){$('user-email').textContent=session.user.email||'Signed in';$('user-avatar').textContent=(session.user.email||'G').charAt(0).toUpperCase();await refreshWorkspace();}
    const initial=location.hash.replace('#','');if(session&&initial)navigate(initial==='home'?'dashboard':initial);
    
    if($('quick-url')&&initial==='scan')navigate('scan');
  }
  setAuthMode('signin'); setSignedIn(false); init();
})();