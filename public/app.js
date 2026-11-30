/* Claude Cert Prep — vanilla JS, no build step.
   data/certs.json lists the exams; data/<cert>.json holds one pack per exam:
   domains → { summary, topics[{name,desc}], flashcards[{t,f,b}], quiz[{t,q,c?,o[],a[],x,off?}] }.
   Progress lives in localStorage and, inside claude.ai, syncs to the artifact database. */
"use strict";

/* ---------- storage ---------- */
var LS={
  get:function(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},
  set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
};
var S=LS.get('cca-hub2',null)||{res:{},flash:{},runs:[],plan:LS.get('cca-plan',{}),planT:LS.get('cca-plan-t',0)};
S.res=S.res||{};S.flash=S.flash||{};S.runs=S.runs||[];S.planT=S.planT||0;
S.profile=S.profile||{name:'',start:'',minutes:90,skipWeekends:false,exams:{}};S.profile.exams=S.profile.exams||{};S.planDone=S.planDone||{};delete S.plan;

var DB=null,saving=false,dirty=false;
function syncNote(t){var el=document.getElementById('sync');if(el)el.textContent=t}
function body(){return {res:S.res,flash:S.flash,runs:S.runs.slice(-80),profile:S.profile,planDone:S.planDone,planT:S.planT,updated:new Date().toISOString()}}
function save(){
  LS.set('cca-hub2',S);
  if(!DB)return;
  if(saving){dirty=true;return}
  saving=true;dirty=false;
  DB.doc('progress/v2').set(body()).then(function(){syncNote('Progress synced')},function(){syncNote('Progress saved on this device only')})
    .then(function(){saving=false;if(dirty)save()});
}
function newer(a,b){return !b||(a&&a.t>b.t)}
function merge(d){
  if(!d)return true;
  var changed=false;
  ['res','flash'].forEach(function(k){
    var r=d[k]||{};
    Object.keys(r).forEach(function(id){if(newer(r[id],S[k][id]))S[k][id]=r[id]});
    Object.keys(S[k]).forEach(function(id){if(newer(S[k][id],r[id]))changed=true});
  });
  var seen={};S.runs.forEach(function(x){seen[x.id]=1});
  (d.runs||[]).forEach(function(x){if(!seen[x.id]){S.runs.push(x);seen[x.id]=1}});
  S.runs.sort(function(a,b){return a.at<b.at?-1:1});
  if(S.runs.length!==(d.runs||[]).length)changed=true;
  if((d.planT||0)>S.planT){if(d.profile)S.profile=d.profile;S.planDone=d.planDone||{};S.planT=d.planT}else if(S.planT>(d.planT||0))changed=true;
  return changed;
}
function connectDb(){
  if(!window.claude||!window.claude.use){syncNote('Progress saved on this device only');return}
  window.claude.use('db').then(function(db){
    if(!db){syncNote('Progress saved on this device only');return}
    DB=db;
    var timer=setTimeout(function(){syncNote('Sync not reachable yet; progress is saved on this device')},10000);
    db.doc('progress/v2').get().then(function(s){
      clearTimeout(timer);
      var ch=merge(s.exists?s.data():null);
      LS.set('cca-hub2',S);
      if(ch)save();else syncNote('Progress synced');
      route();
    },function(){clearTimeout(timer);syncNote('Progress saved on this device only')});
  },function(){syncNote('Progress saved on this device only')});
}

/* ---------- data ---------- */
var REG=null,PACK={};
function load(){
  return fetch('data/certs.json').then(function(r){return r.json()}).then(function(reg){
    REG=reg;
    return Promise.all(reg.certs.map(function(c){
      return fetch('data/'+c.id+'.json').then(function(r){return r.json()}).then(function(p){
        PACK[c.id]=p;
        p.domains.forEach(function(d){
          var meta=c.domains.filter(function(m){return m.num===d.num})[0];
          d.name=meta.name;d.weight=meta.weight;d.cert=c.id;
          d.quiz.forEach(function(q,i){q.id=c.id+'-d'+d.num+'-'+(q.k||i);q.d=d.num;q.cert=c.id});
          d.flashcards.forEach(function(f,i){f.id=c.id+'-d'+d.num+'-f'+i});
        });
      });
    }));
  });
}
function cert(id){return REG.certs.filter(function(c){return c.id===id})[0]}
function dom(cid,n){return PACK[cid].domains.filter(function(d){return d.num===n})[0]}
function allQ(cid){var a=[];PACK[cid].domains.forEach(function(d){a=a.concat(d.quiz)});return a}

/* ---------- scoring ---------- */
function stat(items){
  var n=items.length,ans=0,ok=0;
  items.forEach(function(q){var r=S.res[q.id];if(r){ans++;if(r.ok)ok++}});
  return {n:n,ans:ans,ok:ok,acc:ans?Math.round(ok/ans*100):null,score:n?Math.round(ok/n*100):0};
}
function readiness(cid){
  var sum=0,any=false;
  PACK[cid].domains.forEach(function(d){var s=stat(d.quiz);if(s.ans)any=true;sum+=d.weight*s.score/100});
  return any?Math.round(sum):null;
}
function topicStat(d,t){return stat(d.quiz.filter(function(q){return q.t===t}))}
function isMissed(q){return S.res[q.id]&&!S.res[q.id].ok}

/* ---------- helpers ---------- */
var app=document.getElementById('app');
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function fmt(s){return esc(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>')}
function shuffle(a){a=a.slice();for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t}return a}
function bar(p,target){return '<div class="bar'+(target?' target':'')+'"><i style="width:'+Math.max(0,Math.min(100,p||0))+'%"></i></div>'}
function L(k){return 'ABCDEF'[k]}
function fmtT(s){s=Math.max(0,s);var m=Math.floor(s/60),x=s%60;return m+':'+(x<10?'0':'')+x}
function pct(v){return v==null?'–':v+'%'}
function daysTo(dstr){var p=dstr.split('-');var t=new Date();return Math.round((new Date(+p[0],+p[1]-1,+p[2])-new Date(t.getFullYear(),t.getMonth(),t.getDate()))/86400000)}
var timerId=null;
function stopTimer(){if(timerId){clearInterval(timerId);timerId=null}}

/* ---------- router (plain #names only) ---------- */
var view={tab:'overview'};
function go(h){if(location.hash==='#'+h)route();else location.hash=h}
window.addEventListener('hashchange',route);
document.querySelectorAll('[data-go]').forEach(function(b){b.onclick=function(){go(b.getAttribute('data-go'))}});
function setNav(k){document.querySelectorAll('[data-go]').forEach(function(b){if(b.getAttribute('data-go')===k)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')})}
function route(){
  if(!REG)return;
  stopTimer();
  var h=(location.hash||'').slice(1)||'home',m;
  window.scrollTo(0,0);
  if(h==='insights'){setNav('insights');return viewInsights()}
  if(h==='plan'){setNav('plan');return viewPlan()}
  if(h==='resources'){setNav('resources');return viewResources()}
  if(h==='cheatsheet'){setNav('cheatsheet');return viewCheat()}
  if((m=h.match(/^mock-(.+)$/))&&cert(m[1])){setNav('home');return viewMockSetup(m[1])}
  if((m=h.match(/^(.+)-d(\d+)$/))&&cert(m[1])&&dom(m[1],+m[2])){setNav('home');return viewDomain(m[1],+m[2])}
  if(cert(h)){setNav('home');return viewCert(h)}
  setNav('home');viewHome();
}

/* ---------- views: home ---------- */
function viewHome(){
  var h='<h1>Claude certification prep</h1><p class="sub">Work domain by domain: read the objectives, drill flashcards, take the domain quiz, then run timed mocks weighted like the real exam. Domains and topics follow the exam guides that apply from Dec 7, 2026 (v1.1 for Developer Foundations and Architect Professional).</p><div class="grid2" style="margin-top:16px">';
  REG.certs.forEach(function(c){
    var r=readiness(c.id),qs=allQ(c.id),st=stat(qs),dl=c.date?daysTo(c.date):null;
    h+='<a class="card" href="#'+c.id+'"><div class="row" style="justify-content:flex-start"><span class="pill">'+esc(c.code)+'</span><span class="pill warn">Guide '+esc(c.guide)+'</span>'+(dl!=null&&dl>=0?'<span class="pill good">'+(dl===0?'Exam today':dl+' days')+'</span>':'')+'</div>'+
      '<h3 style="margin:8px 0 4px">'+esc(c.name)+'</h3><div class="tiny muted">'+c.domains.length+' domains · '+c.exam.items+' items / '+c.exam.minutes+' min · pass '+c.exam.pass+'/1000</div>'+
      '<div style="margin-top:10px">'+bar(r,true)+'</div><div class="tiny muted" style="margin-top:4px">'+(r==null?'No answers yet · '+qs.length+' practice questions':'Readiness <b>'+r+'%</b> · '+st.ans+'/'+qs.length+' answered · '+pct(st.acc)+' accuracy')+'</div></a>';
  });
  h+='</div><p class="tiny muted" style="margin-top:12px">Readiness = correct answers per domain (unanswered count as 0), weighted by the domain\'s exam weight. The line on each bar marks the 80% target.</p>';
  app.innerHTML=h;
}

/* ---------- views: cert ---------- */
function viewCert(cid){
  var c=cert(cid),p=PACK[cid],r=readiness(cid),st=stat(allQ(cid));
  var h='<div class="crumb"><button onclick="go(\'home\')">Exams</button> /</div><h1>'+esc(c.name)+'</h1>'+
    '<p class="sub">'+esc(c.code)+' · '+c.exam.items+' items'+(c.exam.scored?' ('+c.exam.scored+' scored)':'')+' · '+c.exam.minutes+' min · pass '+c.exam.pass+'/1000 · guide '+esc(c.guide)+(c.note?' · '+esc(c.note):'')+'</p>'+
    '<div class="stats"><div class="stat"><b>'+pct(r)+'</b><span>readiness (target 80%)</span></div><div class="stat"><b>'+st.ans+'/'+st.n+'</b><span>questions answered</span></div><div class="stat"><b>'+pct(st.acc)+'</b><span>accuracy so far</span></div></div>'+
    '<div class="row" style="margin:16px 0 8px;justify-content:flex-start"><button class="btn" onclick="go(\'mock-'+cid+'\')">Timed mock exam</button>'+
    (allQ(cid).some(isMissed)?'<button class="btn alt" id="retry">Retry missed ('+allQ(cid).filter(isMissed).length+')</button>':'')+'</div>'+
    '<div class="card"><div class="dom tiny muted" style="padding-top:0"><span>#</span><span>Domain</span><span>Readiness</span><span style="text-align:right">Weight</span></div>';
  p.domains.forEach(function(d){
    var s=stat(d.quiz);
    h+='<div class="dom"><span class="n">'+d.num+'</span><div><button class="link" onclick="go(\''+cid+'-d'+d.num+'\')">'+esc(d.name)+'</button><div class="tiny muted">'+s.ans+'/'+s.n+' answered · '+pct(s.acc)+' accuracy</div></div>'+bar(s.score,true)+'<b>'+d.weight+'%</b></div>';
  });
  h+='</div>';
  app.innerHTML=h;
  var rb=document.getElementById('retry');
  if(rb)rb.onclick=function(){
    var items=allQ(cid).filter(isMissed);
    app.innerHTML='<div class="crumb"><button onclick="go(\''+cid+'\')">'+esc(c.code)+'</button> / Retry missed</div><div id="qz"></div>';
    practice(document.getElementById('qz'),shuffle(items),{title:'Missed questions',cert:cid,kind:'retry',back:cid});
  };
}

/* ---------- views: domain ---------- */
function viewDomain(cid,n){
  var c=cert(cid),d=dom(cid,n),s=stat(d.quiz);
  var tabs=[['overview','Overview'],['flash','Flashcards ('+d.flashcards.length+')'],['quiz','Quiz ('+d.quiz.length+')']];
  var h='<div class="crumb"><button onclick="go(\'home\')">Exams</button> / <button onclick="go(\''+cid+'\')">'+esc(c.code)+'</button> /</div>'+
    '<h1>Domain '+d.num+': '+esc(d.name)+'</h1><p class="sub">'+d.weight+'% of the exam · '+s.ans+'/'+s.n+' answered · '+pct(s.acc)+' accuracy</p>'+
    '<div class="tabs" role="tablist">'+tabs.map(function(t){return '<button role="tab" data-tab="'+t[0]+'" aria-selected="'+(view.tab===t[0])+'">'+t[1]+'</button>'}).join('')+'</div><div id="pane"></div>';
  app.innerHTML=h;
  app.querySelectorAll('[data-tab]').forEach(function(b){b.onclick=function(){view.tab=b.getAttribute('data-tab');viewDomain(cid,n)}});
  var pane=document.getElementById('pane');
  if(view.tab==='flash')return flashcards(pane,d);
  if(view.tab==='quiz')return quizStart(pane,c,d);
  var o='<div class="card"><p style="margin:0">'+fmt(d.summary)+'</p></div><h2 style="margin:20px 0 8px">Objectives in the guide</h2><div class="card">';
  d.topics.forEach(function(t){
    var ts=topicStat(d,t.name);
    o+='<div class="topic"><div><b style="text-align:left;font-family:var(--f-body);font-size:15px">'+esc(t.name)+'</b></div><b>'+(ts.ans?ts.ok+'/'+ts.ans:'–')+'</b><p>'+fmt(t.desc)+'</p></div>';
  });
  o+='</div><div class="row" style="margin-top:16px;justify-content:flex-start"><button class="btn" id="toQuiz">Start the domain quiz</button><button class="btn alt" id="toFlash">Drill flashcards</button>'+domainVideosLink(cid,n)+'</div>';
  pane.innerHTML=o;
  document.getElementById('toQuiz').onclick=function(){view.tab='quiz';viewDomain(cid,n)};
  document.getElementById('toFlash').onclick=function(){view.tab='flash';viewDomain(cid,n)};
  var tv=document.getElementById('toVids');if(tv)tv.onclick=function(){vidFilter=cid;go('resources')};
}

/* ---------- flashcards ---------- */
function flashcards(el,d){
  var deck=d.flashcards.slice(),onlyAgain=false,i=0,flipped=false;
  function list(){return onlyAgain?deck.filter(function(f){return !(S.flash[f.id]&&S.flash[f.id].v==='known')}):deck}
  function draw(){
    var ls=list();
    var known=deck.filter(function(f){return S.flash[f.id]&&S.flash[f.id].v==='known'}).length;
    if(!ls.length){el.innerHTML='<div class="card empty">You marked every card as known. <button class="btn alt sm" id="all">Show all cards</button></div>';document.getElementById('all').onclick=function(){onlyAgain=false;i=0;draw()};return}
    if(i>=ls.length)i=0;
    var f=ls[i];
    el.innerHTML='<div class="row" style="margin-bottom:10px"><span class="small muted">Card '+(i+1)+' of '+ls.length+' · '+known+'/'+deck.length+' known</span><button class="chip" id="filter" aria-pressed="'+onlyAgain+'">Only cards not known yet</button></div>'+
      '<button class="flash'+(flipped?' back':'')+'" id="card" aria-label="Flip card"><span class="side">'+(flipped?'Answer':'Question')+' · '+esc(f.t)+'</span><span>'+fmt(flipped?f.b:f.f)+'</span></button>'+
      '<div class="row" style="margin-top:10px"><span class="tiny muted">Click the card or press Space to flip</span><span><button class="btn alt sm" id="again">Again</button> <button class="btn sm" id="known">Known</button></span></div>';
    document.getElementById('card').onclick=function(){flipped=!flipped;draw()};
    document.getElementById('filter').onclick=function(){onlyAgain=!onlyAgain;i=0;flipped=false;draw()};
    document.getElementById('again').onclick=function(){mark(f,'again')};
    document.getElementById('known').onclick=function(){mark(f,'known')};
  }
  function mark(f,v){S.flash[f.id]={v:v,t:Date.now()};save();flipped=false;if(!(onlyAgain&&v==='known'))i++;draw()}
  draw();
}

/* ---------- quiz: domain start ---------- */
function quizStart(el,c,d){
  var s=stat(d.quiz),missed=d.quiz.filter(isMissed),unseen=d.quiz.filter(function(q){return !S.res[q.id]});
  el.innerHTML='<div class="card"><p style="margin:0 0 12px">Practice mode: answer, check, read why each option is right or wrong. Multi-answer items say how many to pick, like the real exam.</p>'+
    '<div class="row" style="justify-content:flex-start"><button class="btn" id="qa">All '+d.quiz.length+' questions</button>'+
    (unseen.length&&unseen.length<d.quiz.length?'<button class="btn alt" id="qu">Not answered yet ('+unseen.length+')</button>':'')+
    (missed.length?'<button class="btn alt" id="qm">Missed ('+missed.length+')</button>':'')+'</div></div>';
  function start(items,title){el.innerHTML='';practice(el,shuffle(items),{title:title,cert:c.id,kind:'domain',domain:d.num,back:c.id+'-d'+d.num})}
  document.getElementById('qa').onclick=function(){start(d.quiz,'Domain '+d.num)};
  var qu=document.getElementById('qu');if(qu)qu.onclick=function(){start(unseen,'Domain '+d.num+' · not answered')};
  var qm=document.getElementById('qm');if(qm)qm.onclick=function(){start(missed,'Domain '+d.num+' · missed')};
}

/* ---------- question rendering ---------- */
function qHtml(q,i,total,extra){
  var multi=q.a.length>1,d=dom(q.cert,q.d);
  var h='<div class="q-meta"><span class="pill">D'+q.d+' · '+esc(d.name)+'</span><span class="pill warn">'+esc(q.t)+'</span>'+(q.off?'<span class="pill good">Official sample</span>':'')+
    '<span class="mono small muted">'+(i+1)+' / '+total+'</span>'+(extra||'')+'</div>';
  if(q.s)h+='<p class="small muted" style="margin:0 0 8px">Scenario: '+esc(q.s)+'</p>';
  h+='<p class="q-text">'+fmt(q.q)+'</p>';
  if(q.c)h+='<pre><code>'+esc(q.c)+'</code></pre>';
  if(multi)h+='<p class="small" style="margin:0 0 8px"><b>Choose '+q.a.length+'.</b></p>';
  q.o.forEach(function(t,k){h+='<button class="opt" data-k="'+k+'" aria-pressed="false"><span class="k">'+L(k)+'.</span><span>'+fmt(t)+'</span></button>'});
  return h;
}
function right(q,sel){return sel.length===q.a.length&&sel.every(function(k){return q.a.indexOf(k)>=0})}
function bindOpts(el,q,sel,onChange){
  var multi=q.a.length>1,btns=el.querySelectorAll('.opt');
  function paint(){btns.forEach(function(x){x.setAttribute('aria-pressed',String(sel.indexOf(+x.getAttribute('data-k'))>=0))})}
  btns.forEach(function(b){b.onclick=function(){
    if(el.dataset.locked)return;
    var k=+b.getAttribute('data-k');
    if(!multi){sel.length=0;sel.push(k)}
    else{var ix=sel.indexOf(k);if(ix>=0)sel.splice(ix,1);else if(sel.length<q.a.length)sel.push(k)}
    paint();onChange&&onChange();
  }});
  paint();
}
function record(q,ok){var p=S.res[q.id];S.res[q.id]={ok:ok?1:0,t:Date.now(),n:(p&&p.n||0)+1}}
function logRun(o){
  o.id='r'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);o.at=new Date().toISOString();
  S.runs.push(o);save();
}
function breakdown(answers){
  var doms={},tops={};
  answers.forEach(function(a){
    var k=a.q.d;doms[k]=doms[k]||[0,0];doms[k][1]++;if(a.ok)doms[k][0]++;
    var t='D'+a.q.d+' '+a.q.t;tops[t]=tops[t]||[0,0];tops[t][1]++;if(a.ok)tops[t][0]++;
  });
  return {doms:doms,topics:tops};
}

/* ---------- practice runner ---------- */
function practice(el,items,o){
  var i=0,ok=0,answers=[];
  function draw(){
    var q=items[i],sel=[];
    el.innerHTML='<div class="card"><div id="qbody">'+qHtml(q,i,items.length)+'</div><div id="fb"></div><div class="row"><span class="mono small muted" id="cnt">Correct: '+ok+'/'+answers.length+'</span><span><button class="btn" id="chk" disabled>Check</button> <button class="btn alt" id="nx" hidden>'+(i+1===items.length?'See result':'Next')+'</button></span></div></div>';
    var qb=document.getElementById('qbody'),chk=document.getElementById('chk');
    bindOpts(qb,q,sel,function(){chk.disabled=sel.length!==q.a.length});
    chk.onclick=function(){
      var good=right(q,sel);qb.dataset.locked='1';
      qb.querySelectorAll('.opt').forEach(function(b){var k=+b.getAttribute('data-k'),A=q.a.indexOf(k)>=0,Sx=sel.indexOf(k)>=0;b.setAttribute('aria-pressed','false');if(A&&Sx)b.classList.add('ok');else if(Sx)b.classList.add('no');else if(A)b.classList.add('miss')});
      if(good)ok++;answers.push({q:q,ok:good});record(q,good);save();document.getElementById('cnt').textContent='Correct: '+ok+'/'+answers.length;
      document.getElementById('fb').innerHTML='<div class="expl"><b>'+(good?'Correct.':'Incorrect. Answer: '+q.a.map(L).join(', ')+'.')+'</b> '+fmt(q.x)+'</div>';
      chk.hidden=true;var nx=document.getElementById('nx');nx.hidden=false;nx.focus();
    };
    document.getElementById('nx').onclick=function(){if(i+1===items.length)finish();else{i++;draw();el.scrollIntoView({block:'start'})}};
  }
  function finish(){
    var b=breakdown(answers);
    logRun({cert:o.cert,kind:o.kind,domain:o.domain||null,ok:ok,total:items.length,doms:b.doms,topics:b.topics,missed:answers.filter(function(a){return !a.ok}).map(function(a){return a.q.id})});
    var p=Math.round(ok/items.length*100);
    el.innerHTML='<div class="card"><h2>'+esc(o.title)+': '+ok+' of '+items.length+' ('+p+'%)</h2>'+topicTable(b.topics,o.cert)+
      '<div class="row" style="margin-top:12px;justify-content:flex-start"><button class="btn" id="again">Run again</button><button class="btn alt" id="back">Back</button></div></div>';
    document.getElementById('again').onclick=function(){practice(el,shuffle(items),o)};
    document.getElementById('back').onclick=function(){view.tab='overview';go(o.back)};
  }
  draw();
}
function topicTable(tops,cid){
  var keys=Object.keys(tops).sort(function(a,b){return tops[a][0]/tops[a][1]-tops[b][0]/tops[b][1]});
  if(!keys.length)return '';
  return '<p class="tiny muted" style="margin:12px 0 4px;text-transform:uppercase;letter-spacing:.05em">By topic, weakest first</p>'+keys.map(function(k){var v=tops[k];return '<div class="topic" style="grid-template-columns:1fr 120px 56px;align-items:center"><span class="small">'+esc(k)+'</span>'+bar(v[0]/v[1]*100)+'<b>'+v[0]+'/'+v[1]+'</b></div>'}).join('');
}

/* ---------- mock exam ---------- */
function viewMockSetup(cid){
  var c=cert(cid),pool=allQ(cid).length,full=Math.min(c.exam.items,pool);
  var sizes=[[20,'Quick · 20'],[40,'Half · 40'],[full,'Full · '+full]];
  var sel=20;
  function draw(){
    var mins=Math.round(sel*c.exam.minutes/c.exam.items);
    app.innerHTML='<div class="crumb"><button onclick="go(\'home\')">Exams</button> / <button onclick="go(\''+cid+'\')">'+esc(c.code)+'</button> /</div><h1>Timed mock: '+esc(c.code)+'</h1>'+
      '<div class="card" style="margin-top:12px"><p style="margin:0 0 10px">Questions are drawn from every domain in proportion to the exam weights. Like the real exam: no feedback until you submit, you can flag items and move back and forth, and the clock runs at exam pace ('+c.exam.minutes+' min for '+c.exam.items+' items).</p>'+
      '<div class="chips" id="sz">'+sizes.map(function(s){return '<button class="chip" data-n="'+s[0]+'" aria-pressed="'+(s[0]===sel)+'">'+s[1]+'</button>'}).join('')+'</div>'+
      '<p class="small muted" style="margin:10px 0 0">Time limit: '+mins+' minutes. Pool: '+pool+' questions.</p><div style="margin-top:12px"><button class="btn" id="go">Start mock</button></div></div>';
    app.querySelectorAll('#sz .chip').forEach(function(b){b.onclick=function(){sel=+b.getAttribute('data-n');draw()}});
    document.getElementById('go').onclick=function(){mock(cid,sel)};
  }
  draw();
}
function weightedPick(cid,n){
  var ds=PACK[cid].domains,alloc=ds.map(function(d){var x=n*d.weight/100;return {d:d,k:Math.floor(x),r:x-Math.floor(x)}});
  var left=n-alloc.reduce(function(s,a){return s+a.k},0);
  alloc.slice().sort(function(a,b){return b.r-a.r}).slice(0,left).forEach(function(a){a.k++});
  var out=[],spare=0;
  alloc.forEach(function(a){var pool=shuffle(a.d.quiz);var take=Math.min(a.k,pool.length);spare+=a.k-take;out=out.concat(pool.slice(0,take))});
  if(spare>0){var rest=shuffle(allQ(cid).filter(function(q){return out.indexOf(q)<0}));out=out.concat(rest.slice(0,spare))}
  return shuffle(out);
}
function mock(cid,n){
  var c=cert(cid),items=weightedPick(cid,n),sel=items.map(function(){return []}),flags=items.map(function(){return false}),i=0;
  var left=Math.round(items.length*c.exam.minutes*60/c.exam.items),confirmSubmit=false;
  function draw(){
    var q=items[i];
    var ansCount=sel.filter(function(s){return s.length}).length;
    app.innerHTML='<div class="row" style="margin-bottom:8px"><h2>'+esc(c.code)+' mock</h2><span class="timer" id="tm">'+fmtT(left)+'</span></div>'+
      '<div class="card"><div id="qbody">'+qHtml(q,i,items.length,flags[i]?'<span class="pill warn">Flagged</span>':'')+'</div>'+
      '<div class="row" style="margin-top:8px"><span><button class="btn alt sm" id="pv" '+(i===0?'disabled':'')+'>Previous</button> <button class="btn alt sm" id="fl">'+(flags[i]?'Unflag':'Flag for review')+'</button></span><button class="btn sm" id="nx">'+(i+1===items.length?'Review & submit':'Next')+'</button></div></div>'+
      '<div class="dots" aria-label="Question navigator">'+items.map(function(_,k){return '<button data-i="'+k+'" class="'+(sel[k].length?'ans ':'')+(k===i?'cur ':'')+(flags[k]?'flag':'')+'">'+(k+1)+'</button>'}).join('')+'</div>'+
      '<div class="row"><span class="small muted">'+ansCount+' of '+items.length+' answered · '+flags.filter(Boolean).length+' flagged</span><button class="btn" id="sub">'+(confirmSubmit?'Confirm submit'+(ansCount<items.length?' ('+(items.length-ansCount)+' unanswered)':''):'Submit exam')+'</button></div>';
    bindOpts(document.getElementById('qbody'),q,sel[i],function(){var b=app.querySelector('.dots button[data-i="'+i+'"]');if(b)b.classList.toggle('ans',sel[i].length>0)});
    document.getElementById('pv').onclick=function(){i--;confirmSubmit=false;draw()};
    document.getElementById('nx').onclick=function(){if(i+1<items.length)i++;confirmSubmit=false;draw()};
    document.getElementById('fl').onclick=function(){flags[i]=!flags[i];draw()};
    app.querySelectorAll('.dots button').forEach(function(b){b.onclick=function(){i=+b.getAttribute('data-i');confirmSubmit=false;draw()}});
    document.getElementById('sub').onclick=function(){if(confirmSubmit)submit();else{confirmSubmit=true;draw()}};
  }
  timerId=setInterval(function(){left--;var t=document.getElementById('tm');if(t){t.textContent=fmtT(left);t.classList.toggle('low',left<300)}if(left<=0)submit()},1000);
  function submit(){
    stopTimer();
    var answers=items.map(function(q,k){var g=right(q,sel[k]);record(q,g);return {q:q,ok:g,sel:sel[k]}});
    var ok=answers.filter(function(a){return a.ok}).length,b=breakdown(answers);
    logRun({cert:cid,kind:'mock',ok:ok,total:items.length,doms:b.doms,topics:b.topics,missed:answers.filter(function(a){return !a.ok}).map(function(a){return a.q.id}),
      unanswered:answers.filter(function(a){return !a.sel.length}).length,secondsLeft:Math.max(0,left)});
    var p=Math.round(ok/items.length*100),onlyWrong=false;
    function drawRes(){
      var h='<div class="crumb"><button onclick="go(\''+cid+'\')">'+esc(c.code)+'</button> / Mock result</div><div class="card"><h2>'+ok+' of '+items.length+' correct ('+p+'%)</h2>'+
        '<p class="small muted">'+(p>=80?'At or above the 80% target.':'Below the 80% target.')+' Time left: '+fmtT(Math.max(0,left))+'. The real exam reports a scaled score (pass = 720/1000), so treat this percentage as an estimate.</p>';
      h+='<p class="tiny muted" style="margin:12px 0 4px;text-transform:uppercase;letter-spacing:.05em">By domain</p>';
      PACK[cid].domains.forEach(function(d){var v=b.doms[d.num];if(!v)return;h+='<div class="topic" style="grid-template-columns:1fr 120px 56px;align-items:center"><span class="small">D'+d.num+' '+esc(d.name)+' · '+d.weight+'%</span>'+bar(v[0]/v[1]*100,true)+'<b>'+v[0]+'/'+v[1]+'</b></div>'});
      h+=topicTable(b.topics,cid)+'</div><div class="row" style="margin:16px 0 8px"><h2>Review</h2><button class="chip" id="ow" aria-pressed="'+onlyWrong+'">Only incorrect</button></div>';
      answers.forEach(function(a,k){
        if(onlyWrong&&a.ok)return;
        var q=a.q;
        h+='<div class="card rev" style="margin-bottom:10px"><div class="q-meta"><span class="pill '+(a.ok?'good':'bad')+'">'+(k+1)+' · '+(a.ok?'Correct':a.sel.length?'Incorrect':'Unanswered')+'</span><span class="pill">D'+q.d+'</span><span class="pill warn">'+esc(q.t)+'</span></div><p class="small" style="margin:0 0 8px">'+fmt(q.q)+'</p>'+(q.c?'<pre><code>'+esc(q.c)+'</code></pre>':'')+
          q.o.map(function(t,j){var A=q.a.indexOf(j)>=0,Sx=a.sel.indexOf(j)>=0;return '<div class="opt'+(A&&Sx?' ok':Sx?' no':A?' miss':'')+'" style="cursor:default"><span class="k">'+L(j)+'.</span><span class="small">'+fmt(t)+'</span></div>'}).join('')+
          '<div class="expl">'+fmt(q.x)+'</div></div>';
      });
      h+='<div class="row" style="justify-content:flex-start"><button class="btn" onclick="go(\'mock-'+cid+'\')">New mock</button><button class="btn alt" onclick="go(\''+cid+'\')">Back to '+esc(c.code)+'</button></div>';
      app.innerHTML=h;window.scrollTo(0,0);
      document.getElementById('ow').onclick=function(){onlyWrong=!onlyWrong;drawRes()};
    }
    drawRes();
  }
  draw();
}

/* ---------- insights ---------- */
function viewInsights(){
  var h='<h1>Insights</h1><p class="sub">Where you stand per exam and which objectives need work. Topics need at least 2 answers to be ranked.</p>';
  REG.certs.forEach(function(c){
    var r=readiness(c.id);
    h+='<div class="card" style="margin-top:12px"><div class="row"><h3>'+esc(c.name)+'</h3><span class="mono">'+pct(r)+'</span></div><div style="margin:8px 0 12px">'+bar(r,true)+'</div>';
    PACK[c.id].domains.forEach(function(d){var s=stat(d.quiz);h+='<div class="topic" style="grid-template-columns:1fr 120px 64px;align-items:center"><span class="small">D'+d.num+' '+esc(d.name)+' <span class="muted">· '+d.weight+'%</span></span>'+bar(s.score,true)+'<b>'+pct(s.acc)+'</b></div>'});
    h+='</div>';
  });
  var weak=[];
  REG.certs.forEach(function(c){PACK[c.id].domains.forEach(function(d){d.topics.forEach(function(t){var s=topicStat(d,t.name);if(s.ans>=2)weak.push({c:c,d:d,t:t.name,s:s})})})});
  weak.sort(function(a,b){return a.s.ok/a.s.ans-b.s.ok/b.s.ans});
  h+='<h2 style="margin:24px 0 8px">Weakest objectives</h2><div class="card">'+(weak.length?weak.slice(0,10).map(function(w){return '<div class="topic" style="grid-template-columns:1fr 56px;align-items:center"><span class="small"><span class="pill">'+esc(w.c.code)+' D'+w.d.num+'</span>'+esc(w.t)+'</span><b>'+w.s.ok+'/'+w.s.ans+'</b></div>'}).join(''):'<p class="muted small" style="margin:0">Answer a few more questions to see your weak spots.</p>')+'</div>';
  var runs=S.runs.slice(-12).reverse();
  h+='<h2 style="margin:24px 0 8px">Recent sessions</h2><div class="card">'+(runs.length?'<div class="tbl"><table><thead><tr><th>When</th><th>Exam</th><th>Type</th><th>Score</th></tr></thead><tbody>'+runs.map(function(r){var cc=cert(r.cert);return '<tr><td class="mono small">'+esc((r.at||'').slice(0,16).replace('T',' '))+'</td><td>'+esc(cc?cc.code:r.cert)+'</td><td>'+esc(r.kind+(r.domain?' D'+r.domain:''))+'</td><td class="mono">'+r.ok+'/'+r.total+' ('+Math.round(r.ok/r.total*100)+'%)</td></tr>'}).join('')+'</tbody></table></div>':'<p class="muted small" style="margin:0">No sessions yet.</p>')+'</div>';
  h+='<h2 style="margin:24px 0 8px">Back up your progress</h2><div class="card"><p class="small" style="margin:0 0 10px">Progress is stored in this browser. Export it to move to another browser or machine, or to keep a backup.</p><div class="row" style="justify-content:flex-start"><button class="btn alt" id="exp">Export progress</button><label class="btn alt" for="imp" style="cursor:pointer">Import progress</label><input type="file" id="imp" accept="application/json" hidden><span class="small muted" id="impmsg"></span></div></div>';
  app.innerHTML=h;
  document.getElementById('exp').onclick=exportProgress;
  document.getElementById('imp').onchange=function(e){var f=e.target.files[0];if(!f)return;importProgress(f,function(err){document.getElementById('impmsg').textContent=err?'That file could not be read as progress data.':'Progress imported.';if(!err)setTimeout(route,600)})};
}

/* ---------- dates ---------- */
function pad2(n){return (n<10?'0':'')+n}
function dkey(d){return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())}
function dparse(s){var p=String(s).split('-');return new Date(+p[0],+p[1]-1,+p[2])}
function addDays(d,n){var x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()+n);return x}
function todayKey(){return dkey(new Date())}
var DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dlabel(k){var d=dparse(k);return DOW[d.getDay()]+' '+MON[d.getMonth()]+' '+d.getDate()}

/* ---------- plan generator (rule-based) ----------
   Rules, in order:
   1. Exam day for each selected exam.
   2. The day before each exam: final review (or a light evening review if that day is itself an exam day).
   3. Weekends become rest days when "skip weekends" is on (exam-related days excepted).
   4. One full mock per exam on the latest free day in the 5 days before its final review;
      if none is free, a shorter mock is folded into the final review.
   5. Remaining days are study days. Each exam gets a share proportional to its number of domains,
      scaled up when your readiness for it is low (share = domains × (1.5 − readiness)),
      and only days before its own exam date. Days are filled earliest-exam-first, overflow goes to
      the exam with the fewest days relative to its share.
   6. Inside an exam, domains are ordered by weight. More days than domains → extra deep-practice days
      on the heaviest domains. Fewer days → domains are packed by weight; 3+ domains on one day switch
      to triage mode (quiz first, read only where you miss).
   7. Daily tasks scale with the minutes per day (60 / 90 / 120). */
function genPlan(pf){
  var out={days:[],exams:[],warn:[]};
  var start=dparse(pf.start||todayKey());
  var exams=REG.certs.filter(function(c){return pf.exams[c.id]}).map(function(c){return {c:c,key:pf.exams[c.id],d:dparse(pf.exams[c.id])}});
  exams.forEach(function(e){if(e.d<start)out.warn.push(e.c.code+' is dated before the plan start and was left out.')});
  exams=exams.filter(function(e){return e.d>=start}).sort(function(a,b){return a.d-b.d});
  out.exams=exams;
  if(!exams.length)return out;
  var last=exams[exams.length-1].d,map={};
  for(var d=start;d<=last;d=addDays(d,1)){var o={key:dkey(d),dow:d.getDay(),items:[],slot:null};out.days.push(o);map[o.key]=o}
  exams.forEach(function(e){var o=map[e.key];o.items.push({kind:'exam',cert:e.c.id});o.slot='exam'});
  exams.forEach(function(e){
    var o=map[dkey(addDays(e.d,-1))];e.finalKey=o?o.key:null;
    if(!o)return;
    if(o.slot==='exam')o.items.push({kind:'evening',cert:e.c.id});
    else{o.items.push({kind:'final',cert:e.c.id});o.slot='final'}
  });
  if(pf.skipWeekends)out.days.forEach(function(o){if(!o.slot&&(o.dow===0||o.dow===6)){o.slot='rest';o.items.push({kind:'rest'})}});
  exams.forEach(function(e){
    var limit=e.finalKey?dparse(e.finalKey):e.d,placed=false;
    for(var i=out.days.length-1;i>=0;i--){
      var o=out.days[i],od=dparse(o.key);
      if(od>=limit)continue;
      if(od<addDays(limit,-5))break;
      if(!o.slot){o.slot='mock';o.items.push({kind:'mock',cert:e.c.id});placed=true;break}
    }
    if(!placed){
      var host=e.finalKey?map[e.finalKey]:map[e.key];
      host.items.forEach(function(it){if(it.cert===e.c.id&&(it.kind==='final'||it.kind==='evening'))it.foldMock=true});
    }
  });
  var free=out.days.filter(function(o){return !o.slot});
  var share=exams.map(function(e){var r=readiness(e.c.id)||0;return e.c.domains.length*(0.5+(1-r/100))}),tot=share.reduce(function(a,b){return a+b},0);
  var quota=share.map(function(s){return Math.max(1,Math.round(free.length*s/tot))});
  var assigned=exams.map(function(){return []});
  free.forEach(function(o){
    var od=dparse(o.key);
    var elig=exams.map(function(_,i){return i}).filter(function(i){return exams[i].d>od});
    if(!elig.length){o.slot='rest';o.items.push({kind:'rest'});return}
    var pick=null;
    for(var j=0;j<elig.length;j++)if(assigned[elig[j]].length<quota[elig[j]]){pick=elig[j];break}
    if(pick===null)pick=elig.slice().sort(function(a,b){return assigned[a].length/quota[a]-assigned[b].length/quota[b]})[0];
    assigned[pick].push(o);o.slot='study';
  });
  exams.forEach(function(e,i){
    var days=assigned[i];
    if(!days.length){out.warn.push('No free study day before '+e.c.code+'. Its plan is only a mock and a final review.');return}
    var doms=PACK[e.c.id].domains.slice().sort(function(a,b){return b.weight-a.weight});
    var buckets=days.map(function(){return {doms:[],w:0,deep:false}});
    if(days.length>=doms.length){
      doms.forEach(function(dm,k){buckets[k].doms.push(dm.num);buckets[k].w=dm.weight});
      for(var k=doms.length;k<days.length;k++){buckets[k].doms.push(doms[(k-doms.length)%doms.length].num);buckets[k].deep=true}
    }else{
      doms.forEach(function(dm){var b=buckets.slice().sort(function(x,y){return x.w-y.w})[0];b.doms.push(dm.num);b.w+=dm.weight});
      buckets.forEach(function(b){b.doms.sort(function(x,y){return x-y})});
    }
    days.forEach(function(o,k){o.items.push({kind:'study',cert:e.c.id,doms:buckets[k].doms,deep:buckets[k].deep,first:k===0})});
  });
  if(free.length<exams.length)out.warn.push('Only '+free.length+' free day(s) for '+exams.length+' exams. The plan is very compressed; consider more minutes per day.');
  return out;
}
function itemId(day,it){return day.key+'|'+it.kind+'|'+(it.cert||'')+'|'+(it.doms||[]).join('.')}
function weakest(cid,n){
  var w=[];PACK[cid].domains.forEach(function(d){d.topics.forEach(function(t){var s=topicStat(d,t.name);if(s.ans)w.push({d:d.num,t:t.name,r:s.ok/s.ans})})});
  w.sort(function(a,b){return a.r-b.r});return w.slice(0,n).filter(function(x){return x.r<0.8});
}
function itemView(it){
  var pf=S.profile,m=+pf.minutes||90,c=it.cert?cert(it.cert):null,t=[],title='',go='home',cls='';
  if(it.kind==='exam'){cls='k-exam';title='Exam: '+c.code;go='cheatsheet';t=['Check in early. The name on your ID must match your registration exactly.','No new material today. A quick look at the cheat sheet at most.']}
  else if(it.kind==='evening'){cls='k-evening';title='Tonight: light review for '+c.code+' (exam tomorrow)';go=c.id;
    t=['30 minutes max: retry missed '+c.code+' questions and skim the cheat sheet.'];
    if(it.foldMock)t.push('If you have energy: a quick 20-question '+c.code+' mock.');}
  else if(it.kind==='final'){cls='k-final';title='Final review: '+c.code+' (exam tomorrow)';go=c.id;
    if(it.foldMock)t.push('Morning: 40-question timed '+c.code+' mock, then review every miss.');
    t.push('Retry all missed '+c.code+' questions.');
    var wk=weakest(c.id,3);
    t.push(wk.length?'Weakest objectives right now: '+wk.map(function(x){return 'D'+x.d+' '+x.t}).join('; ')+'.':'Answer more questions to see your weakest objectives here.');
    t.push('Skim the cheat sheet, run the OnVUE system test, confirm your exam time and time zone. Stop early.');}
  else if(it.kind==='mock'){cls='k-mock';title='Mock exam: '+c.code;go='mock-'+c.id;
    var n=Math.min(c.exam.items,allQ(c.id).length);
    t=['Full timed mock ('+n+' questions, '+Math.round(n*c.exam.minutes/c.exam.items)+' min) under exam conditions.','Review every miss and note your two weakest domains.'];
    if(m>=120)t.push('Re-run the quiz of your weakest domain.');}
  else if(it.kind==='study'){
    var names=it.doms.map(function(n){var d=dom(c.id,n);return 'D'+n+' '+d.name});
    title=it.doms.length>2?c.code+' · Triage: D'+it.doms.join(', D'):c.code+' · '+names.join(' + ');go=c.id+'-d'+it.doms[0];
    if(it.first)t.push('Skim the official '+c.code+' exam guide: blueprint and sample questions.');
    if(it.deep){var dd=dom(c.id,it.doms[0]);t.push('Deep practice on D'+dd.num+': retry missed questions, then the flashcards marked “Again”.');
      if(m>=90)t.push('Hands-on (30–45 min): build something for “'+dd.topics[0].name+'”.');}
    else if(it.doms.length>2){t.push('Triage: take the “Not answered yet” quiz for '+it.doms.map(function(n){return 'D'+n}).join(', ')+'; read the objectives only where you miss.');
      t.push('Flashcards for the domains where you scored under 80%.');
      if(m>=120)t.push('Retry every missed question from these domains.');}
    else{it.doms.forEach(function(n){var d=dom(c.id,n),s=stat(d.quiz);t.push('D'+n+': objectives → flashcards → domain quiz'+(s.ans&&s.score>=80?' (already ≥80%: quick check only).':', aim for 80%+.'))});
      if(m>=90){var hd=dom(c.id,it.doms[0]);t.push('Hands-on (30–45 min): build or configure something for “'+hd.topics[0].name+'”.')}
      if(m>=120)t.push('Retry missed questions from earlier days.');}
  }
  else if(it.kind==='rest'){title='Rest day';t=['Optional: 15 minutes of flashcards.']}
  return {title:title,tasks:t,go:go,cls:cls};
}
function viewPlan(){
  var pf=S.profile;if(!pf.start)pf.start=todayKey();
  var h='<h1>'+(pf.name?esc(pf.name)+'\'s study plan':'Study plan')+'</h1><p class="sub">Set your exam dates and the plan is built from fixed rules: exam weights, days available, a mock and a final review before every exam.</p>';
  h+='<div class="card" style="margin-top:12px"><div class="form">'+
    '<label class="field"><span>Your name (optional)</span><input type="text" id="pf-name" value="'+esc(pf.name)+'" placeholder="e.g. Jose"></label>'+
    '<label class="field"><span>Start date</span><input type="date" id="pf-start" value="'+esc(pf.start)+'"></label>'+
    '<label class="field"><span>Time per day</span><select id="pf-min">'+[[60,'1 hour'],[90,'1.5 hours'],[120,'2 hours']].map(function(o){return '<option value="'+o[0]+'"'+(+pf.minutes===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select></label>'+
    '<label class="field"><span>Weekends</span><span style="text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink)"><input type="checkbox" id="pf-wk"'+(pf.skipWeekends?' checked':'')+'> Rest on weekends</span></label></div>'+
    '<p class="tiny muted" style="margin:14px 0 4px;text-transform:uppercase;letter-spacing:.05em">Exams you are taking</p>';
  REG.certs.forEach(function(c){var on=!!pf.exams[c.id]||pf.exams[c.id]==='';h+='<div class="examrow"><input type="checkbox" data-ex="'+c.id+'" id="ex-'+c.id+'"'+(pf.exams[c.id]!==undefined?' checked':'')+'><label for="ex-'+c.id+'"><b>'+esc(c.code)+'</b> <span class="small muted">'+esc(c.name)+'</span></label><input type="date" data-exd="'+c.id+'" value="'+esc(pf.exams[c.id]||'')+'"'+(pf.exams[c.id]===undefined?' disabled':'')+' aria-label="'+esc(c.code)+' exam date"></div>'});
  h+='</div>';
  var plan=genPlan({start:pf.start,exams:Object.keys(pf.exams).reduce(function(o,k){if(pf.exams[k])o[k]=pf.exams[k];return o},{}),skipWeekends:pf.skipWeekends,minutes:pf.minutes});
  plan.warn.forEach(function(w){h+='<div class="card" style="margin-top:12px;border-color:var(--warn);background:var(--warn-soft)"><span class="small">'+esc(w)+'</span></div>'});
  if(!plan.days.length){h+='<div class="card empty" style="margin-top:12px">Tick the exams you are taking and set their dates to generate your plan.</div>';app.innerHTML=h;bindPlanForm();return}
  var items=[],done=0,tk=todayKey();
  plan.days.forEach(function(day){day.items.forEach(function(it){if(it.kind!=='rest'){items.push(it);if(S.planDone[itemId(day,it)])done++}})});
  h+='<div class="row" style="margin:20px 0 8px"><h2>'+plan.days.length+' days · '+plan.exams.length+' exam'+(plan.exams.length>1?'s':'')+'</h2><span class="small muted">'+done+'/'+items.length+' tasks done'+(plan.days.some(function(d){return d.key===tk})?' · <button class="btn alt sm" id="jump">Jump to today</button>':'')+'</span></div>'+bar(items.length?done/items.length*100:0)+'<div class="card" style="margin-top:12px">';
  plan.days.forEach(function(day){
    var cls=day.key<tk?' past':day.key===tk?' today':'';
    h+='<div class="pday'+cls+'" id="d-'+day.key+'"><div class="when"><b>'+dlabel(day.key)+'</b>'+(day.key===tk?'<span class="pill">Today</span>':'')+'</div><div>';
    day.items.forEach(function(it){
      var v=itemView(it),id=itemId(day,it),dn=!!S.planDone[id];
      h+='<div class="pitem'+(dn?' done':'')+'">'+(it.kind==='rest'?'<span></span>':'<input type="checkbox" data-pid="'+esc(id)+'"'+(dn?' checked':'')+' aria-label="Done: '+esc(v.title)+'">')+
        '<div><h3 class="'+v.cls+'">'+esc(v.title)+'</h3><ul>'+v.tasks.map(function(x){return '<li>'+fmt(x)+'</li>'}).join('')+'</ul>'+
        (it.kind==='rest'?'':'<button class="btn alt sm" style="margin-top:6px" data-open="'+v.go+'">Open</button>')+'</div></div>';
    });
    h+='</div></div>';
  });
  h+='</div><p class="tiny muted" style="margin-top:12px">How the plan is built: exam day; final review the day before; one full mock in the 5 days before that (or a shorter one folded into the final review); the remaining days split between exams in proportion to their number of domains (more days where your readiness is lower), heaviest domains first; tasks scale with your time per day. Change any setting and the plan updates.</p>';
  app.innerHTML=h;bindPlanForm();
  app.querySelectorAll('[data-pid]').forEach(function(cb){cb.onchange=function(){var id=cb.getAttribute('data-pid');if(cb.checked)S.planDone[id]=true;else delete S.planDone[id];S.planT=Date.now();save();var y=window.scrollY;viewPlan();window.scrollTo(0,y)}});
  app.querySelectorAll('[data-open]').forEach(function(b){b.onclick=function(){view.tab='overview';go(b.getAttribute('data-open'))}});
  var j=document.getElementById('jump');if(j)j.onclick=function(){var el=document.getElementById('d-'+tk);if(el)el.scrollIntoView({block:'center'})};
}
function bindPlanForm(){
  var pf=S.profile;
  function upd(){S.planT=Date.now();save();var y=window.scrollY;viewPlan();window.scrollTo(0,y)}
  document.getElementById('pf-name').onchange=function(e){pf.name=e.target.value.trim();upd()};
  document.getElementById('pf-start').onchange=function(e){pf.start=e.target.value||todayKey();upd()};
  document.getElementById('pf-min').onchange=function(e){pf.minutes=+e.target.value;upd()};
  document.getElementById('pf-wk').onchange=function(e){pf.skipWeekends=e.target.checked;upd()};
  app.querySelectorAll('[data-ex]').forEach(function(cb){cb.onchange=function(){var id=cb.getAttribute('data-ex');if(cb.checked)pf.exams[id]=pf.exams[id]||'';else delete pf.exams[id];upd()}});
  app.querySelectorAll('[data-exd]').forEach(function(inp){inp.onchange=function(){pf.exams[inp.getAttribute('data-exd')]=inp.value;upd()}});
}

/* ---------- resources (videos) ----------
   Videos live in resources/videos/ in the repo. Optional metadata: resources/manifest.json.
   When served by the bundled CLI, /__videos lists the folder, so new files show up without editing anything.
   File names like ccar-f-d1-agentic-loops.mp4 are tagged with exam and domain automatically. */
var VIDS=null,vidFilter='all';
var VID_EXT=/\.(mp4|webm|m4v|mov|ogg)$/i;
function titleFromFile(f){
  var base=f.replace(VID_EXT,'').replace(/^(ccar-f|ccdv-f|ccar-p|ccdv-p)[-_]?(d\d+)?[-_]?/i,'');
  base=base.replace(/[-_]+/g,' ').trim();
  return base?base.charAt(0).toUpperCase()+base.slice(1):f;
}
function tagFromFile(f){
  var m=f.match(/^(ccar-f|ccdv-f|ccar-p|ccdv-p)(?:[-_]d(\d+))?/i);
  return m?{cert:m[1].toLowerCase(),domain:m[2]?+m[2]:null}:{cert:null,domain:null};
}
function loadVideos(){
  if(VIDS)return Promise.resolve(VIDS);
  var man=fetch('resources/manifest.json',{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});
  var lst=fetch('__videos',{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});
  return Promise.all([man,lst]).then(function(x){
    var m=x[0]&&x[0].videos||[],l=x[1]&&x[1].files,list=[],seen={};
    var have=l?l.reduce(function(o,f){o[f.name]=f;return o},{}):null;
    m.forEach(function(v){
      var tag=tagFromFile(v.file||'');
      var e={file:v.file||null,url:v.url||null,title:v.title||(v.file?titleFromFile(v.file):'Untitled'),description:v.description||'',
        cert:v.cert||tag.cert,domain:v.domain!=null?v.domain:tag.domain};
      e.status=e.url?'link':!e.file?'soon':have?(have[e.file]?'ready':'soon'):'unknown';
      if(e.file)seen[e.file]=1;list.push(e);
    });
    (l||[]).forEach(function(f){if(seen[f.name])return;var tag=tagFromFile(f.name);list.push({file:f.name,title:titleFromFile(f.name),description:'',cert:tag.cert,domain:tag.domain,status:'ready',size:f.size})});
    VIDS={list:list,server:!!l,manifest:!!x[0]};
    return VIDS;
  });
}
function viewResources(){
  app.innerHTML='<h1>Resources</h1><div class="empty">Loading videos…</div>';
  loadVideos().then(function(V){
    var h='<h1>Resources</h1><p class="sub">Study videos from the repository\'s <code>resources/videos/</code> folder.</p>';
    var counts={all:V.list.length,general:V.list.filter(function(v){return !v.cert}).length};
    REG.certs.forEach(function(c){counts[c.id]=V.list.filter(function(v){return v.cert===c.id}).length});
    h+='<div class="chips" style="margin:12px 0">'+[['all','All']].concat(REG.certs.map(function(c){return [c.id,c.code]})).concat([['general','General']]).map(function(f){return '<button class="chip" data-vf="'+f[0]+'" aria-pressed="'+(vidFilter===f[0])+'">'+f[1]+' ('+(counts[f[0]]||0)+')</button>'}).join('')+'</div>';
    var shown=V.list.filter(function(v){return vidFilter==='all'||(vidFilter==='general'?!v.cert:v.cert===vidFilter)});
    if(!V.list.length){
      h+='<div class="card"><p style="margin:0 0 8px"><b>No videos yet.</b></p><p class="small" style="margin:0">'+(V.server?'Drop video files into <code>resources/videos/</code> and reload this page.':'Run the app locally with the bundled CLI (<code>npm start</code> or <code>npx</code>) to list the folder automatically, or describe videos in <code>resources/manifest.json</code>.')+' Name files like <code>ccar-f-d1-agentic-loops.mp4</code> to tag them with exam and domain automatically.</p></div>';
    }else if(!shown.length){h+='<div class="card empty">No videos for this filter yet.</div>'}
    else{
      var groups={};shown.forEach(function(v){var k=(v.cert||'zz')+'|'+(v.domain==null?99:v.domain);(groups[k]=groups[k]||[]).push(v)});
      Object.keys(groups).sort().forEach(function(k){
        var g=groups[k],v0=g[0],c=v0.cert?cert(v0.cert):null,dm=c&&v0.domain?dom(c.id,v0.domain):null;
        h+='<h2 style="margin:20px 0 8px;font-size:17px">'+(c?esc(c.code)+(dm?' · D'+dm.num+' '+esc(dm.name):' · General'):'General')+'</h2><div class="card">';
        g.forEach(function(v,ix){
          var vid='v-'+k.replace(/[^a-z0-9]/gi,'')+'-'+ix;
          h+='<div class="vid'+(v.status==='soon'?' soon':'')+'"><div><b>'+esc(v.title)+'</b>'+(v.status==='soon'?' <span class="pill warn">Coming soon</span>':'')+
            (v.description?'<div class="small muted">'+fmt(v.description)+'</div>':'')+(v.file?'<div class="tiny muted mono">'+esc(v.file)+(v.size?' · '+Math.round(v.size/1048576)+' MB':'')+'</div>':'')+'</div>'+
            (v.status==='link'?'<a class="btn alt sm" href="'+esc(v.url)+'" target="_blank" rel="noopener">Open link</a>':v.status==='soon'?'<span></span>':'<button class="btn sm" data-play="'+vid+'" data-src="resources/videos/'+encodeURIComponent(v.file)+'">Play</button>')+
            '<div id="'+vid+'" style="grid-column:1/-1"></div></div>';
        });
        h+='</div>';
      });
    }
    h+='<div class="card" style="margin-top:16px"><p class="small" style="margin:0"><b>Adding videos:</b> put files in <code>resources/videos/</code> (mp4 or webm). Optional titles, descriptions and placeholders for upcoming videos go in <code>resources/manifest.json</code>.</p></div>';
    app.innerHTML=h;
    app.querySelectorAll('[data-vf]').forEach(function(b){b.onclick=function(){vidFilter=b.getAttribute('data-vf');viewResources()}});
    app.querySelectorAll('[data-play]').forEach(function(b){b.onclick=function(){
      var box=document.getElementById(b.getAttribute('data-play'));
      if(box.innerHTML){box.innerHTML='';b.textContent='Play';return}
      box.innerHTML='<video controls preload="metadata" src="'+b.getAttribute('data-src')+'"></video><p class="tiny muted" hidden>This video could not be loaded here. Run the app locally to watch it.</p>';
      var v=box.querySelector('video');v.onerror=function(){box.querySelector('p').hidden=false};
      v.play().catch(function(){});b.textContent='Close';
    }});
  });
}
function domainVideosLink(cid,n){
  if(!VIDS)return '';
  var k=VIDS.list.filter(function(v){return v.cert===cid&&v.domain===n&&v.status!=='soon'}).length;
  return k?'<button class="btn alt" id="toVids">Videos ('+k+')</button>':'';
}

/* ---------- export / import progress ---------- */
function exportProgress(){
  var blob=new Blob([JSON.stringify(S,null,1)],{type:'application/json'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='claude-cert-prep-progress-'+todayKey()+'.json';
  document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},500);
}
function importProgress(file,done){
  var r=new FileReader();
  r.onload=function(){try{var d=JSON.parse(r.result);merge(d);if(d.profile&&!S.profile.exams)S.profile=d.profile;save();done(null)}catch(e){done(e)}};
  r.readAsText(file);
}

/* ---------- cheat sheet ---------- */
var CHEAT=[
 
['Agentic loop: who decides what',
 '<p class="muted small">The model requests, your code executes. A hook decides without asking the model.</p>'+
 '<div class="flow"><div class="node">Request to Claude</div><span class="arrow">→</span><div class="node key">What is <code>stop_reason</code>?</div></div>'+
 '<div class="grid2"><div class="node good"><b>"end_turn"</b><br>Done. Return the final answer.</div>'+
 '<div class="node warn"><b>"tool_use"</b><br>Pre-tool hook (deterministic) → run tool → append <code>tool_result</code> → call again.</div></div>'+
 '<div class="grid2"><div class="node bad"><b>"max_tokens"</b><br>The answer was cut off. Detect it; never show it as complete.</div>'+
 '<div class="node bad"><b>"refusal"</b><br>The model declined. Route to a safety or human path; don\'t retry blindly.</div></div>'],
['Streaming: which event is which',
 '<div class="flow"><div class="node">message_start</div><div class="node">content_block_start</div><div class="node">content_block_delta ×N</div><div class="node warn">content_block_stop<br><span class="small">closes ONE block</span></div></div>'+
 '<div class="flow"><div class="node">… more blocks …</div><div class="node key"><code>message_delta</code><br><span class="small">carries stop_reason and usage</span></div><div class="node good"><code>message_stop</code><br><span class="small">end of the message</span></div></div>'+
 '<p class="small"><b>Classic bug:</b> treating the first <code>content_block_stop</code> as the end and never reading the stop reason.</p>'],
['Caching: by change cadence',
 '<div class="layers"><div class="layer">Tools + system prompt <span class="muted">· never changes</span></div><div class="bp">BREAKPOINT 1</div><div class="layer">Customer policy document <span class="muted">· changes a few times a day</span></div><div class="bp">BREAKPOINT 2</div><div class="layer">User question <span class="muted">· unique per request</span></div></div>'+
 '<div class="grid2"><div class="node bad"><b>Anti-pattern:</b> one breakpoint after the question, or a timestamp at the top of the prompt. Every prefix is unique, so there are no reads.</div>'+
 '<div class="node warn"><b>Right place, still no reads?</b> Requests arrive slower than the 5-minute default lifetime. Use the 1-hour lifetime.</div></div>'],
['Failure router: classify before retrying',
 '<div class="tbl"><table><thead><tr><th>Signal</th><th>Right action</th><th>Don\'t</th></tr></thead><tbody>'+
 '<tr><td>429 rate limit</td><td>Back off, honor retry-after, retry</td><td>Switch models for no reason</td></tr>'+
 '<tr><td>529 overloaded / 5xx</td><td>Back off and retry; circuit breaker if sustained</td><td>Retry forever</td></tr>'+
 '<tr><td>400 invalid request</td><td>Fix the request (e.g. trim context)</td><td>Back off and retry</td></tr>'+
 '<tr><td><code>max_tokens</code> stop</td><td>Raise the output budget or split the task</td><td>Retry unchanged</td></tr>'+
 '<tr><td>Refusal</td><td>Safety-handling path; track the rate</td><td>Retry in a loop</td></tr>'+
 '<tr><td>Timeout on a side-effecting tool</td><td>Retry with an idempotency key</td><td>Retry without one</td></tr>'+
 '<tr><td>Tool error</td><td>Return a structured error (category, isRetryable)</td><td>Return an empty “success”</td></tr></tbody></table></div>'],
['Where the human gate goes',
 '<div class="grid2">'+
 '<div class="node good"><b>Reversible + low stakes</b><br>No gate. Audit log.</div>'+
 '<div class="node warn"><b>Reversible + high stakes</b><br>Deterministic constraint (e.g. only the address on file) or a light gate.</div>'+
 '<div class="node warn"><b>Irreversible + low stakes</b><br>Automated validation before execution.</div>'+
 '<div class="node bad"><b>Irreversible + high stakes</b><br>Fixed pre-execution approval. Never “model confidence.”</div></div>'],
['The lethal trifecta',
 '<div class="flow"><div class="node">Private data access</div><span class="arrow">+</span><div class="node">Untrusted input</div><span class="arrow">+</span><div class="node">External communication</div></div>'+
 '<div class="node key">If an agent has all three, break one with a control <b>outside the model</b>: recipient allowlist, data scoped to the ticket\'s own account, approval for external sends. A prompt warns but doesn\'t protect. Logging detects but doesn\'t prevent.</div>'],
['Which Claude Code file does what',
 '<div class="tbl"><table><thead><tr><th>Need</th><th>Where</th><th>Shared?</th></tr></thead><tbody>'+
 '<tr><td>Team instructions and conventions</td><td><code>./CLAUDE.md</code></td><td>Yes, committed</td></tr>'+
 '<tr><td>Personal preferences, all projects</td><td><code>~/.claude/CLAUDE.md</code></td><td>No</td></tr>'+
 '<tr><td>Conventions by file pattern (e.g. <code>**/*.test.tsx</code>)</td><td><code>.claude/rules/</code> with glob frontmatter</td><td>Yes</td></tr>'+
 '<tr><td>Team slash command</td><td><code>.claude/commands/</code></td><td>Yes</td></tr>'+
 '<tr><td>Reusable procedure loaded on demand</td><td><code>.claude/skills/</code> (SKILL.md, <code>allowed-tools</code>, <code>context: fork</code>)</td><td>Yes</td></tr>'+
 '<tr><td>Team permissions and hooks</td><td><code>.claude/settings.json</code></td><td>Yes</td></tr>'+
 '<tr><td>Personal permissions for one project</td><td><code>.claude/settings.local.json</code></td><td>No</td></tr>'+
 '<tr><td>Team MCP servers</td><td><code>.mcp.json</code> (secrets via env vars)</td><td>Yes</td></tr>'+
 '<tr><td>Org policy nobody can override</td><td>Managed settings</td><td>Enforced</td></tr>'+
 '<tr><td>Non-interactive / CI</td><td><code>claude -p</code>, <code>--output-format json</code></td><td>–</td></tr></tbody></table></div>'],
['Deployment surfaces: what you accept',
 '<div class="tbl"><table><thead><tr><th></th><th>Anthropic API</th><th>Customer cloud (Bedrock, Vertex AI, Foundry)</th></tr></thead><tbody>'+
 '<tr><td>New features</td><td>Arrive here first</td><td>May lag</td></tr>'+
 '<tr><td>Residency inside the customer\'s cloud boundary</td><td>Not by itself</td><td>Yes</td></tr>'+
 '<tr><td>Agent runtime and session state</td><td>Can be hosted (Claude Managed Agents)</td><td>You own them</td></tr></tbody></table></div>'+
 '<p class="small muted">Summarized from the Arch-P guide\'s reasoning. Zero data retention is about how long data is kept, not where it is processed.</p>']
];
var RULES=[
 'If an error has financial, legal or destructive consequences, enforce it in code (hook, prerequisite check, allowlist, approval gate). Prompts and few-shot examples are probabilistic.',
 'Classify the failure before retrying: rate limit, overloaded, max_tokens stop, refusal and invalid request each need a different response.',
 'Fix the layer where the failure starts: wrong tool chosen → tool description; wrong subtasks → coordinator decomposition; masked error → integration layer.',
 'Prefer the proportionate first step. “Most effective first step” rarely means a new classifier, a routing layer or a model upgrade.',
 'Self-reported confidence is poorly calibrated. Never use it alone to gate irreversible actions or escalation; calibrate field-level scores on labeled data first.',
 'Retries with side effects need an idempotency key. Retries cannot create information that is not in the source.',
 'Calibrate an LLM judge against human labels before giving it gating power. Name the bias: position, verbosity, self-preference, drift.',
 'Cache by change cadence: tools and system first, one breakpoint per change level, unique content last. Watch cache_read_input_tokens.',
 'Untrusted content is data, not instructions. Break the private data + untrusted input + external send combination with a deterministic control.',
 'Least privilege and least footprint: 4–5 focused tools per agent beat 18 generic ones.',
 'An option that claims no trade-off is usually wrong: surface, runtime and SLA choices always cost something.',
 'Match the API to the latency need: Batches (50% off, up to 24 h, no SLA) for overnight work; synchronous for anything someone waits on.'
];
function viewCheat(){
  var h='<h1>Cheat sheet</h1><p class="sub">Patterns that decide most questions.</p><div class="card" style="margin-top:12px"><h2 style="margin-bottom:8px">Rules</h2><ol class="rules">'+RULES.map(function(r){return '<li>'+fmt(r)+'</li>'}).join('')+'</ol></div>';
  CHEAT.forEach(function(v){h+='<div class="card" style="margin-top:12px"><h2 style="margin-bottom:4px">'+v[0]+'</h2>'+v[1]+'</div>'});
  app.innerHTML=h;
}

/* ---------- boot ---------- */
load().then(function(){route();connectDb();loadVideos().catch(function(){})},function(e){
  app.innerHTML='<div class="empty">The question packs could not be loaded ('+esc(e&&e.message)+'). Start the app with <code>npm start</code> (or the npx command in the README) instead of opening index.html directly.</div>';
  syncNote('');
});
