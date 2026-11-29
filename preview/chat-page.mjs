function client() {
  const root = document.documentElement;
  const ar = root.lang === 'ar';
  const t = (english, arabic) => ar ? arabic : english;
  const $ = id => document.getElementById(id);
  const themeControl = $('dashboard-theme');
  const themes = ['system','light','dark'];
  const applyTheme = value => {
    if(value==='system') delete root.dataset.theme;
    else root.dataset.theme=value;
  };
  let savedTheme;
  try { savedTheme=localStorage.getItem('badp-dashboard-theme'); } catch {}
  themeControl.value=themes.includes(savedTheme)?savedTheme:(root.dataset.theme??'system');
  applyTheme(themeControl.value);
  themeControl.addEventListener('change',()=>{
    if(!themes.includes(themeControl.value)) return;
    applyTheme(themeControl.value);
    try { localStorage.setItem('badp-dashboard-theme',themeControl.value); } catch {}
  });
  const error = $('error');
  const labels = {
    queued: t('Queued', 'في الانتظار'), running: t('Running', 'قيد التنفيذ'),
    paused: t('Paused', 'متوقفة'), review: t('Ready for review', 'جاهزة للمراجعة'),
    blocked: t('Blocked', 'متعذرة'), plan: t('Planning', 'التخطيط'),
    patch: t('Building', 'الإنشاء'), test: t('Testing', 'الاختبار'),
    preview: t('Saving preview', 'حفظ المعاينة'),
  };
  const names = {
    daily_limit: t('Daily task limit reached. Try again tomorrow.', 'بلغت الحد اليومي للمهام. حاول مجددًا غدًا.'),
    invalid_attachment: t('Attach a TXT, MD, CSV or JSON file up to 4 KB.', 'أرفق ملف TXT أو MD أو CSV أو JSON بحجم لا يتجاوز 4 كيلوبايت.'),
    invalid_state: t('The task has changed. Check its latest status.', 'تغيّرت حالة المهمة. اطّلع على حالتها الحالية.'),
    engineering_attachment: t('Remove the attachment to inspect the repository. Attachments are supported in chat requests.', 'أزل المرفق لإجراء فحص المستودع. تدعم طلبات المحادثة إرفاق الملفات.'),
  };
  async function api(path, options) {
    const response = await fetch('/api/chat'+path, options);
    if (response.status === 401) {
      location.assign('/');
      throw Error('unauthorized');
    }
    const body = await response.json();
    if (!response.ok) throw Error(body.error);
    return body;
  }
  function show(err) {
    error.textContent = names[err.message] ?? t('The request could not be completed. Try again.', 'تعذّر إكمال الطلب. حاول مجددًا.');
  }
  function node(tag, label) {
    const value = document.createElement(tag);
    if (label) value.textContent = label;
    return value;
  }
  async function refresh() {
    const {tasks} = await api('');
    const fingerprint = JSON.stringify(tasks.map(task => [task, task.state === 'running' && Date.now()/1000-task.updated_at > 120]));
    if (fingerprint === refresh.last) return;
    refresh.last = fingerprint;
    $('history').replaceChildren(...tasks.reverse().map(task => {
      const article = node('article');
      const prompt = node('p', task.prompt);
      prompt.dir = 'auto';
      prompt.className = 'message';
      article.append(prompt);
      if (task.attachment_name) article.append(node('small', task.attachment_name));
      const category = {design:t('Design','تصميم'),report:t('Report','تقرير'),
        code:t('Programming draft','مسودة برمجية'),general:t('General request','طلب عام')}[task.kind];
      const status = [category, labels[task.state] ?? task.state].filter(Boolean).join(' · ');
      const phase = task.state === 'running' && labels[task.stage] ? ' · '+labels[task.stage] : '';
      article.append(node('p', status+phase));
      const actions = node('div');
      if (task.state === 'review') {
        const link = node('a', t('Open result', 'فتح النتيجة'));
        link.href = '/api/chat/'+task.id+'/preview';
        link.target = '_blank';
        link.rel = 'noopener';
        actions.append(link);
        const checks = node('button', t('View checks', 'عرض الفحوص'));
        checks.onclick = async () => {
          try {
            const result = await api('/'+task.id);
            if (!article.querySelector('ul')) {
              const list = node('ul');
              for (const check of result.checks) list.append(node('li', (check.passed ? '✓ ' : '✗ ')+check.name));
              article.append(list);
            }
          } catch (err) { show(err); }
        };
        actions.append(checks);
      }
      const available = task.state === 'paused' ? ['resume']
        : task.state === 'queued' ? ['pause', 'resume'] : task.state === 'running'
          ? (Date.now()/1000-task.updated_at > 120 ? ['pause', 'resume'] : ['pause']) : [];
      for (const action of available) {
        const button = node('button', action === 'pause' ? t('Stop', 'إيقاف') : t('Resume', 'استئناف'));
        button.onclick = async () => {
          error.textContent = '';
          button.disabled = true;
          try { await api('/'+task.id+'/'+action, {method: 'POST'}); await refresh(); }
          catch (err) { show(err); }
          finally { button.disabled = false; }
        };
        actions.append(button);
      }
      article.append(actions);
      return article;
    }));
    $('empty').hidden = tasks.length > 0;
  }
  async function engineering(payload) {
    const response = await fetch('/api/engineering', payload ? {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload),
    } : {});
    if (!response.ok) throw Error('engineering_unavailable');
    return response.json();
  }
  async function refreshEngineering() {
    const {tasks,intake=[],usage=[],paused,inspection,discovery}=await engineering();
    $('engineering-switch').textContent=paused?t('Resume engineering','استئناف التشغيل الهندسي'):t('Pause engineering','إيقاف التشغيل الهندسي');
    $('engineering-switch').onclick=async()=>{try{
      await engineering({action:paused?'resume-system':'pause-system'});await refreshEngineering();
    }catch(error){show(error);}};
    $('engineering-switch').hidden=false;
    const status=$('engineering-inspection');
    status.textContent=inspection ? t('Latest inspection: ','آخر فحص: ')+new Date(inspection.day*86400000).toISOString().slice(0,10) : '';
    if(inspection){
      const link=node('a',t('View logs','عرض السجل'));
      link.href='https://github.com/bmkamel/bmk-badp/actions/runs/'+inspection.run_id;
      status.append(' ',link);
    }
    const discoveryPanel=$('engineering-discovery');
    discoveryPanel.replaceChildren();
    if(discovery?.report){
      discoveryPanel.append(node('h3',t('Latest repository findings','أحدث نتائج فحص المستودع')));
      const runLink=node('a',t('Open discovery run','فتح تشغيل الاكتشاف'));
      runLink.href='https://github.com/bmkamel/bmk-badp/actions/runs/'+encodeURIComponent(discovery.run_id);
      runLink.target='_blank';runLink.rel='noopener noreferrer';
      discoveryPanel.append(node('p',new Date(discovery.day*86400000).toISOString().slice(0,10)+' · '+discovery.report.findings.length+' '+t('findings','نتائج')),runLink);
      const orders=Array.isArray(discovery.report.workOrders)?discovery.report.workOrders:[];
      if(orders.length){
        const list=node('ul');
        for(const item of orders){
          const line=node('li');
          line.append(node('span',(item.path||'')+' · '+(item.kind||'')+' · '+(item.risk||'unclassified')+' · '+(item.status||'review-required')));
          const source=(discovery.report.sources||[]).find(entry=>entry.url===item.research);
          const evidence=item.sourceStatus==='retrieved'?t('Official source retrieved','تم جلب المصدر الرسمي')
            :item.sourceStatus==='unavailable'?t('Official source unavailable','المصدر الرسمي غير متاح')
            :t('Source not verified','لم يتم التحقق من المصدر');
          line.append(' ',node('small',evidence));
          if(source?.status==='retrieved'&&typeof source.excerpt==='string'&&source.excerpt.trim()){
            const details=node('details');
            details.append(node('summary',t('Evidence excerpt','مقتطف الدليل')));
            details.append(node('p',source.excerpt.slice(0,4000)));
            line.append(details);
          }
          if(item.research){
            try{const url=new URL(item.research);if(url.protocol==='https:'){const link=node('a',t('Research','المصدر'));link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';line.append(' ',link);}}catch{}
          }
          list.append(line);
        }
        discoveryPanel.append(list);
      }else discoveryPanel.append(node('p',t('No research work orders were identified.','لم تُكتشف مهام بحث هندسي.')));
      discoveryPanel.append(node('small',t('Findings are review-only and cannot authorize execution.','النتائج للمراجعة فقط ولا تمنح صلاحية التنفيذ.')));
      const opportunities=Array.isArray(discovery.report.dashboardOpportunities)?discovery.report.dashboardOpportunities:[];
      if(opportunities.length){
        discoveryPanel.append(node('h3',t('Dashboard requirements not yet met','متطلبات لوحة المتابعة غير المكتملة')));
        const list=node('ul');
        for(const item of opportunities){
          const line=node('li');
          line.append(node('span',(item.title||item.requirement)+' · '+(item.status||'review-required')));
          line.append(' ',node('small',item.verifierAvailable
            ?t('Trusted verifier available','يوجد تحقق موثوق')
            :t('Execution blocked: trusted task-specific test is not registered','التنفيذ متوقف: لم يُسجل اختبار موثوق خاص بالمهمة')));
          list.append(line);
        }
        discoveryPanel.append(list);
      }
    }
    renderEngineering({tasks,intake,usage});
  }

  let engineeringRecords;
  function renderEngineering(data) {
    engineeringRecords=data;
    const {tasks,intake,usage}=data;
    const filter=$('engineering-filter').value;
    const query=$('engineering-search').value.trim().toLowerCase();
    const records=[...intake,...tasks];
    const fingerprint=JSON.stringify([records,usage,filter,query]);
    if (fingerprint===refreshEngineering.last) return;
    refreshEngineering.last=fingerprint;
    const cards=$('engineering-summary');
    for(const card of cards.querySelectorAll('button')){
      const state=card.dataset.state;
      card.querySelector('strong').textContent=state==='all'?records.length:records.filter(task=>task.status===state).length;
      card.setAttribute('aria-pressed',String(state===filter));
    }
    const visible=records.filter(task=>(filter==='all'||task.status===filter) &&
      [task.id,task.command,task.kind,task.recipe,task.pr,task.run_id,task.merge_sha]
        .some(value=>String(value??'').toLowerCase().includes(query)));
    $('engineering-result-count').textContent=t('Showing','المعروض')+' '+visible.length+' / '+records.length;
    $('engineering-empty').hidden=visible.length!==0;
    $('engineering-history').replaceChildren(...visible.map(task=>{
      const line=node('li');
      const status={queued:t('Queued','في الانتظار'),running:t('Running','قيد التنفيذ'),
        paused:t('Paused','متوقفة'),blocked:t('Blocked','متعذرة'),verified:t('Deployment verified','تم التحقق من النشر')};
      const title=task.command||({'theme-actions':t('Arabic theme controls','تعريب زر المظهر'),'language-names':t('Language names','أسماء اللغات'),'dashboard-data-freshness':t('Dashboard data freshness','حداثة بيانات اللوحة'),'dashboard-retry-visibility':t('Task retry visibility','إظهار محاولات المهام')}[task.kind])||(task.recipe==='dashboard-theme-selector'?t('Dashboard theme selector','اختيار مظهر اللوحة'):task.kind==='dashboard-theme'?t('Dashboard theme','مظهر اللوحة'):t('Composer keyboard shortcut','اختصار لوحة المفاتيح'));
      const stage=status[task.status]||({inspected:t('Inspected','تم الفحص'),needs_scope:t('Requires engineering review','تحتاج مراجعة النطاق')}[task.status]);
      line.append(node('span',title+' · '+stage+' '));
      if(task.reason) line.append(node('small',task.reason==='daily_quota'?t('Daily quota reserved. Retries next UTC day.','الحصة اليومية محجوزة. تُستأنف المحاولة في اليوم التالي بتوقيت UTC.'):task.reason));
      if(task.summary) line.append(node('small',JSON.parse(task.summary).join(', ')||t('No eligible change','لا يوجد تغيير مؤهل')));
      if(task.research){
        const record=JSON.parse(task.research);
        const sources=['https://raw.githubusercontent.com/mdn/content/','https://raw.githubusercontent.com/unicode-org/cldr-json/'];
        if(sources.some(prefix=>record.url?.startsWith(prefix))){
          const link=node('a',t('Research','مصدر البحث'));
          link.href=record.url;
          link.target='_blank';
          link.rel='noopener noreferrer';
          line.append(' ',link,' ');
        }
      }
      if(task.provider) line.append(node('small',task.provider));
      const attempt=usage.find(entry=>entry.task_id===task.id);
      if(attempt && (attempt.prompt_tokens!=null || attempt.completion_tokens!=null)){
        line.append(node('small',' · '+t('Tokens in / out','رموز الإدخال / الإخراج')+' '+(attempt.prompt_tokens??'—')+' / '+(attempt.completion_tokens??'—')));
        if(attempt.reported_cost===0) line.append(node('small',' · $0'));
      }
      if(task.pr){
        const link=node('a',t('Pull request','طلب الدمج'));
        link.href='https://github.com/bmkamel/bmk-badp/pull/'+task.pr;
        line.append(link);
      }
      line.append(' ',node('small',t('Task ID','معرّف المهمة')+' '+task.id));
      if(typeof task.merge_sha==='string' && /^[a-f0-9]{40}$/i.test(task.merge_sha)){
        const link=node('a',t('Merged commit','الالتزام المدمج')+' '+task.merge_sha.slice(0,7));
        link.href='https://github.com/bmkamel/bmk-badp/commit/'+task.merge_sha;
        line.append(' ',link);
      } else {
        line.append(' ',node('small',t('Merge evidence unavailable','دليل الدمج غير متاح')));
      }
      if(task.run_id){
        const link=node('a',t(' Run evidence',' سجل التشغيل'));
        link.href='https://github.com/bmkamel/bmk-badp/actions/runs/'+task.run_id;
        line.append(link);
      }
      if(task.status==='queued'||task.status==='paused'){
        const pause=task.status==='queued';
        const button=node('button',pause?t('Pause','إيقاف'):t('Resume','استئناف'));
        button.onclick=async()=>{try{await engineering({id:task.id,action:pause?'pause':'resume'});await refreshEngineering();}catch(error){show(error);}};
        line.append(button);
      }
      return line;
    }));
  }
  $('prompt').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey) || event.isComposing || $('send').disabled) return;
    event.preventDefault();
    $('composer').requestSubmit();
  });
  $('composer').onsubmit = async event => {
    event.preventDefault();
    error.textContent = '';
    $('send').disabled = true;
    try {
      const command=$('prompt').value.trim();
      const mode=$('engineering-mode').value;
      const development=/افحص|ابحث|طور|طوّر|حسّن|حسن|برمج|أصلح|اصلح|نفذ|inspect|research|improve|implement|fix|develop|build/iu;
      if (mode==='engineering' || (mode==='auto' && /BADP/iu.test(command) && development.test(command))) {
        if($('file').files.length) throw Error('engineering_attachment');
        await engineering({action:'inspect',id:crypto.randomUUID(),command});
        $('composer').reset();
        await refreshEngineering();
        return;
      }
      const file = $('file').files[0];
      if (file?.size > 4000) throw Error('invalid_attachment');
      const attachment = file ? {name: file.name, text: await file.text()} : undefined;
      const payload = {id: crypto.randomUUID(), prompt: $('prompt').value, attachment, allowAi: $('allow-ai').checked};
      await api('', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
      $('composer').reset();
      await refresh();
    } catch (err) { show(err); }
    finally { $('send').disabled = false; }
  };
  refresh().catch(show);
  const loadEngineering=()=>{
    refreshEngineering().then(()=>{
      $('engineering-error').hidden=true;
    }).catch(()=>{
      $('engineering-error').hidden=false;
    });
  };
  const renderLatest=()=>{if(engineeringRecords) renderEngineering(engineeringRecords);};
  $('engineering-filter').addEventListener('change',renderLatest);
  $('engineering-search').addEventListener('input',renderLatest);
  $('engineering-summary').addEventListener('click',event=>{
    const card=event.target.closest('button[data-state]');
    if(!card) return;
    $('engineering-filter').value=card.dataset.state;
    renderLatest();
  });
  loadEngineering();
  setInterval(() => { if (!document.hidden) { refresh().catch(() => {}); loadEngineering(); } }, 3000);
}

export function chatPage(lang, theme) {
  const ar = lang === 'ar';
  const t = (english, arabic) => ar ? arabic : english;
  return `<!doctype html><html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}"${theme === 'light' ? ' data-theme="light"' : ''}><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BADP · ${t('Development chat','محادثة التطوير')}</title>
<style>
:root{color-scheme:dark;--bg:#0b1120;--panel:#141e31;--line:#34425e;--ink:#eef2ff;--accent:#a9def6}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f1f5fb;--panel:#fff;--line:#bdc9dc;--ink:#17253c;--accent:#174d74}}
[data-theme=light]{color-scheme:light;--bg:#f1f5fb;--panel:#fff;--line:#bdc9dc;--ink:#17253c;--accent:#174d74}
[data-theme=dark]{color-scheme:dark;--bg:#0b1120;--panel:#141e31;--line:#34425e;--ink:#eef2ff;--accent:#a9def6}
select{font:inherit;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px system-ui;line-height:1.6}
header{border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:12px max(16px,calc((100% - 760px)/2));gap:12px}
nav,article div,.tools{display:flex;gap:12px;flex-wrap:wrap;align-items:center}main{max-width:760px;margin:auto;padding:20px 16px}
h1{font-size:clamp(26px,5vw,42px);margin:8px 0}a{color:var(--accent)}button{border:1px solid var(--line);border-radius:10px;padding:9px 13px;background:var(--panel);color:inherit;font:inherit;cursor:pointer}
button:disabled{opacity:.6}article{padding:12px 16px;border:1px solid var(--line);border-radius:14px;margin:12px 0;background:var(--panel);overflow-wrap:anywhere}
.message{white-space:pre-wrap;font-weight:600}textarea{background:var(--bg);color:inherit;font:inherit;width:100%;min-height:88px;resize:vertical;border:1px solid var(--line);border-radius:10px;padding:10px}
#composer{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px}#send{background:#b9e6fc;color:#0c1829;font-weight:700}#error{color:#ffb7a7}small{opacity:.8}input[type=file]{max-width:100%}
#engineering-heading{margin-block-start:0}section[aria-labelledby=engineering-heading]{border:1px solid var(--line);background:var(--panel);border-radius:18px;padding:clamp(14px,3vw,24px);margin-block:18px}
.project-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr));gap:10px;margin-block:12px}
.project-metrics button{text-align:start;background:var(--bg);display:grid;gap:4px;align-content:start;min-height:92px}
.project-metrics button[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.project-metrics strong{font-size:1.55rem;color:var(--accent)}.project-filters{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:end}
.project-filters label:first-child{flex:1 1 100%;display:grid;gap:4px}.project-filters input{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px;width:100%}
#engineering-history{list-style:none;padding:0;display:grid;gap:8px}#engineering-history li{border:1px solid var(--line);border-radius:10px;padding:10px;overflow-wrap:anywhere}#engineering-history a,#engineering-history small{margin-inline-end:8px}
</style><header><strong>BMK BADP</strong><nav><a href="?lang=${ar ? 'en' : 'ar'}">${ar ? 'English' : 'العربية'}</a>
<form method="post" action="/auth/logout"><button>${t('Sign out','تسجيل الخروج')}</button></form><label for="dashboard-theme">${t('Theme','المظهر')}</label><select id="dashboard-theme"><option value="system">${t('System','النظام')}</option><option value="light">${t('Light','فاتح')}</option><option value="dark">${t('Dark','داكن')}</option></select></nav></header>
<main><h1>${t('Development chat','محادثة التطوير')}</h1>
<p>${t('Send a design, report, programming or general request in Arabic or English.','أرسل طلب تصميم أو تقرير أو برمجة أو أي طلب عام بالعربية أو الإنجليزية.')}</p>
<section aria-labelledby="engineering-heading"><h2 id="engineering-heading">${t('Project dashboard','لوحة متابعة المشروع')}</h2>
<div id="engineering-summary" class="project-metrics" role="group" aria-label="${t('Filter recent records','تصفية السجلات الحديثة')}">
${[['all',t('Recent records','السجلات الحديثة')],['queued',t('Queued','في الانتظار')],['running',t('Running','قيد التنفيذ')],['verified',t('Deployment verified','تم التحقق من النشر')]].map(([state,label])=>`<button type="button" data-state="${state}" aria-pressed="${state==='all'}"><strong>—</strong><span>${label}</span></button>`).join('')}
</div>
<div class="project-filters">
<label for="engineering-search">${t('Search by command, task ID or PR','ابحث بالأمر أو معرّف المهمة أو طلب الدمج')}
<input id="engineering-search" type="search" dir="auto"></label>
<label for="engineering-filter">${t('Task status','حالة المهمة')}</label>
<select id="engineering-filter">
<option value="all">${t('All statuses','كل الحالات')}</option>
<option value="queued">${t('Queued','في الانتظار')}</option>
<option value="running">${t('Running','قيد التنفيذ')}</option>
<option value="paused">${t('Paused','متوقفة')}</option>
<option value="blocked">${t('Blocked','متعذرة')}</option>
<option value="verified">${t('Deployment verified','تم التحقق من النشر')}</option>
</select></div>
<p id="engineering-result-count" role="status"></p>
<p id="engineering-error" role="status" hidden>${t('Could not refresh project data. Any displayed records are from the last successful refresh.','تعذّر تحديث بيانات المشروع. السجلات الظاهرة، إن وجدت، من آخر تحديث ناجح.')}</p>
<p id="engineering-empty" hidden>${t('No recent records match this view.','لا توجد سجلات حديثة مطابقة لهذا العرض.')}</p><p>${t('Use “Improve BADP dashboard” to queue the next approved interface change.','أرسل «طور واجهة BADP» لإدراج تحسين الواجهة المعتمد في قائمة التنفيذ.')}</p><button id="engineering-switch" hidden></button><p id="engineering-inspection"></p><div id="engineering-discovery"></div><ul id="engineering-history"></ul></section>
<section id="history" aria-label="${t('Conversation history','سجل المحادثة')}"></section>
<p id="empty">${t('No development tasks yet.','لم تُرسل مهام تطوير بعد.')}</p>
<form id="composer"><label for="prompt">${t('Development command','أمر التطوير')}</label>
<label for="engineering-mode">${t('Request type','نوع الطلب')}</label>
<select id="engineering-mode"><option value="auto">${t('Automatic','تلقائي')}</option><option value="engineering">${t('BADP engineering','تطوير BADP')}</option><option value="chat">${t('Chat and previews','محادثة ومعاينات')}</option></select>
<textarea id="prompt" dir="auto" required maxlength="2000" placeholder="${t('Create a static page for the project overview','أنشئ صفحة ثابتة للتعريف بالمشروع')}"></textarea>
<div class="tools"><label for="file">${t('Attach text (4 KB max)','إرفاق ملف نصي (حتى 4 كيلوبايت)')}</label><input id="file" type="file" accept=".txt,.md,.json,.csv">
<label><input id="allow-ai" type="checkbox"> ${t('Send this public command to OpenRouter for an AI draft','إرسال هذا الأمر العام إلى OpenRouter لإعداد مسودة بالذكاء الاصطناعي')}</label>
<button id="send">${t('Send','إرسال')}</button></div><p id="error" role="status"></p></form>
<p><a href="/api/development/validation">${t('Engine verification','التحقق من المحرك')}</a></p>
</main><script src="/dashboard/chat.js" defer></script></html>`;
}

export const chatScript = '('+client.toString()+')();';
