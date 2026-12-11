/* CivicTrack – rule-based grievance triage prototype (vanilla JS, localStorage). */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=864e5,KEY='ct_data',MINE='ct_mine';
/* SLA targets (days by priority level) are prototype-defined, not government standards. NOW() is the single clock; set window.CT_NOW to test. */
const SLA_DAYS={High:3,Medium:7,Low:14},SOON=DAY,NOW=()=>window.CT_NOW!=null?+new Date(window.CT_NOW):Date.now();
const CATS=['Road Damage','Waste Management','Street Lighting','Drainage and Sewage','Water Supply','Public Infrastructure','Other'];
const DEPTS=['Roads and Infrastructure','Sanitation and Waste Management','Electricity and Street Lighting','Water Supply','Drainage and Sewage','General Administration'];
const CAT_DEPT={'Road Damage':DEPTS[0],'Public Infrastructure':DEPTS[0],'Waste Management':DEPTS[1],'Street Lighting':DEPTS[2],'Water Supply':DEPTS[3],'Drainage and Sewage':DEPTS[4],Other:DEPTS[5]};
const STAT=['Submitted','Under Review','Assigned','In Progress','Resolved','Rejected'];
const RULES={'Road Damage':['pothole','road','crack','pavement','tar'],'Waste Management':['garbage','waste','rubbish','dumping','overflowing bin','litter'],
'Street Lighting':['streetlight','street light','lamp','dark road','lighting'],'Drainage and Sewage':['drain','sewage','blocked','overflow','stagnant water','manhole'],
'Water Supply':['water shortage','water leakage','pipeline','water supply','no water','leak'],'Public Infrastructure':['building','footpath','public property','damaged structure','bridge']};
let DB,AP='overview',F={q:'',cat:'',pri:'',st:'',dept:'',sort:'new',page:0},TAB='submit';
const get=id=>DB.list.find(g=>g.id===id),open_=g=>!['Resolved','Rejected'].includes(g.status);
const fd=d=>new Date(d).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
const lvl=p=>p>=8?'High':p>=5?'Medium':'Low';

/* ---------- storage ---------- */
function save(){localStorage.setItem(KEY,JSON.stringify(DB))}
function load(){try{DB=JSON.parse(localStorage.getItem(KEY))}catch(e){DB=null}
 if(!DB||!Array.isArray(DB.list))seed();DB.list.forEach(initSLA);DB.list.filter(open_).forEach(g=>calc(g));save()}
function toast(m,bad){const t=document.createElement('div');t.className='toast'+(bad?' bad':'');t.textContent=m;$('#toasts').append(t);setTimeout(()=>t.remove(),3200)}
function modal(html){$('#mbody').innerHTML=html+'<p><button class="btn ghost sm" data-close>Close</button></p>';$('#modal').classList.remove('hidden')}
const closeM=()=>$('#modal').classList.add('hidden');
function ask(msg,fn){modal(`<h3>Please confirm</h3><p>${esc(msg)}</p><button class="btn warn" id="yes">Confirm</button> `);$('#yes').onclick=()=>{closeM();fn()}}

/* ---------- classification ---------- */
function classify(text){const t=text.toLowerCase(),hits={};let best=null,sc={};
 for(const c in RULES){const h=RULES[c].filter(k=>t.includes(k));if(h.length){hits[c]=h;sc[c]=h.reduce((a,k)=>a+k.length,0);if(!best||sc[c]>sc[best])best=c}}
 return best?{category:best,keywords:hits[best],manual:false,why:`Matched keyword(s) "${hits[best].join('", "')}" → ${best}.`}
 :{category:'Other',keywords:[],manual:true,why:'No category keywords detected; flagged for manual review.'}}

/* ---------- weighted priority: P = 0.4S + 0.3U + 0.2I + 0.1T ---------- */
function calc(g){const t=(g.title+' '+g.description).toLowerCase(),has=a=>a.filter(k=>t.includes(k));
 const base={'Road Damage':5,'Waste Management':4,'Street Lighting':4,'Drainage and Sewage':6,'Water Supply':6,'Public Infrastructure':5}[g.category]||3;
 const s=has(['accident','injur','danger','hazard','electric','live wire','collapse','disease','flood','open manhole','fire']),
  u=has(['urgent','emergency','immediately','asap','days','week','night','school','hospital']),
  i=has(['residents','entire','everyone','colony','families','school','hospital','main road','children','elders']);
 const end=g.resolvedAt?new Date(g.resolvedAt):NOW(),days=Math.max(0,(end-new Date(g.submittedAt))/DAY);
 g.severity=Math.min(10,base+2*s.length);g.urgency=Math.min(10,4+2*u.length);g.impact=Math.min(10,3+2*i.length);
 g.timeSensitivity=Math.min(10,2+Math.floor(days/2));
 g.why={S:`Category base ${base}${s.length?` +2 each for: ${s.join(', ')}`:''} (max 10)`,U:`Base 4${u.length?` +2 each for: ${u.join(', ')}`:''} (max 10)`,
  I:`Base 3${i.length?` +2 each for: ${i.join(', ')}`:''} (max 10)`,T:`Base 2, +1 per 2 days waiting (${days.toFixed(1)} days so far), capped at 10`};
 g.calcScore=Math.round((.4*g.severity+.3*g.urgency+.2*g.impact+.1*g.timeSensitivity)*10)/10;
 g.priorityScore=g.override??g.calcScore;g.priorityLevel=lvl(g.priorityScore)}

/* ---------- duplicate detection (Jaccard + category + location) ---------- */
const STOP=new Set('the and for with near from this that there has have not been very since our are was but its into over'.split(' '));
const tok=s=>new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(w=>w.length>2&&!STOP.has(w)));
function jac(a,b){let n=0;a.forEach(x=>b.has(x)&&n++);const u=a.size+b.size-n;return u?n/u:0}
const locEq=(a,b)=>{a=a.toLowerCase().trim();b=b.toLowerCase().trim();return a===b||a.includes(b)||b.includes(a)};
function findDups(g){const a=tok(g.title+' '+g.description),out=[];
 DB.list.forEach(o=>{if(o.id===g.id||o.status==='Rejected')return;
  const j=jac(a,tok(o.title+' '+o.description)),cm=o.category===g.category,lm=locEq(o.location,g.location),sim=.7*j+.15*cm+.15*lm;
  if(sim>=DB.threshold)out.push({matchId:o.id,similarity:Math.round(sim*100),category:cm?g.category:'Different',location:lm?g.location:'Different',state:'Pending',
   reason:`Text overlap ${Math.round(j*100)}%${cm?', same category':''}${lm?', same location':''}`})});
 return out}

/* ---------- records ---------- */
function log(g,action,detail,by,at){g.activityLog.push({at:at||new Date().toISOString(),by:by||'System',action,detail})}
function createG(d,when=new Date(NOW())){const c=classify(d.title+' '+d.description);
 if(c.manual&&d.category&&d.category!=='Other'){c.category=d.category;c.why+=` Citizen-selected category "${d.category}" used.`}
 const iso=when.toISOString(),g={id:`CT-${when.getFullYear()}-${String(DB.counter++).padStart(4,'0')}`,citizenName:d.citizenName,contactNumber:d.contactNumber||'',
  title:d.title,description:d.description,category:c.category,location:d.location,occurredOn:d.occurredOn||'',support:d.support||'',submittedAt:iso,status:'Submitted',
  department:'',suggestedDept:CAT_DEPT[c.category],duplicateOf:null,duplicateFlags:[],resolutionDetails:'',resolvedAt:null,closedAt:null,override:null,classification:c,seed:!!d.seed,activityLog:[]};
 calc(g);setSLA(g);log(g,'Grievance submitted',`Submitted by ${g.citizenName}`,'Citizen',iso);
 log(g,'Automatic classification',c.why+(c.manual?' [Manual review needed]':''),'System',iso);
 g.duplicateFlags=findDups(g);log(g,'Duplicate detection',g.duplicateFlags.length?g.duplicateFlags.map(f=>`${f.matchId} (${f.similarity}%)`).join(', ')+' flagged for review':'No potential duplicates found','System',iso);
 log(g,'Priority calculated',`P = 0.4×${g.severity} + 0.3×${g.urgency} + 0.2×${g.impact} + 0.1×${g.timeSensitivity} = ${g.calcScore} (${g.priorityLevel})`,'System',iso);
 log(g,'SLA target assigned',`${g.sla.days}-day target (${g.sla.level} priority); deadline ${fd(g.sla.deadline)}`,'System',iso);
 DB.list.push(g);return g}
function update(g,ch,by,at=new Date(NOW())){const iso=at.toISOString(),L=(a,d)=>log(g,a,d,by,iso);
 if(ch.category&&ch.category!==g.category){L('Category corrected',`${g.category} → ${ch.category}`);g.category=ch.category}
 if(ch.department!==undefined&&ch.department!==g.department){L('Department assigned',`${g.department||'None'} → ${ch.department||'None'}`);g.department=ch.department}
 if(ch.override!==undefined&&ch.override!==g.override){g.override=ch.override;L('Priority override',ch.override==null?`Override removed; calculated score ${g.calcScore} restored`:`Calculated ${g.calcScore} overridden to ${ch.override}`)}
 if(ch.remarks)L('Administrative remark',ch.remarks);
 if(ch.resolutionDetails!==undefined&&ch.resolutionDetails!==g.resolutionDetails){g.resolutionDetails=ch.resolutionDetails;L('Resolution details',ch.resolutionDetails)}
 if(ch.status&&ch.status!==g.status){L('Status changed',`${g.status} → ${ch.status}`);g.status=ch.status;
  if(ch.status==='Resolved'){g.resolvedAt=iso;g.closedAt=iso;L('Resolution recorded',`Resolved at ${fd(iso)}`)}else{g.resolvedAt=null;g.closedAt=ch.status==='Rejected'?iso:null}}
 calc(g)}
function seed(){DB={list:[],counter:1,threshold:.5};const A='Dept. Officer';
 [['Pothole on MG Road near bus stop','Large pothole on MG Road near the bus stop has caused two bike accidents. Dangerous for residents and school children.','MG Road',20,'Resolved',0,'Pothole filled and road surface relaid.',6],
 ['Footpath tiles broken near library','Footpath tiles broken near the public library, damaged structure is a hazard for elders.','Library Road',25,'Resolved',0,'Tiles replaced and footpath levelled.',10],
 ['Water leakage from main pipeline','Water leakage from main pipeline flooding the street, wastage of water for residents.','Nehru Street',16,'Resolved',3,'Pipeline joint repaired.',4],
 ['Garbage not collected for days','Garbage dumping and overflowing bin near the market for many days, rubbish spreading on the street.','Gandhi Nagar',14,'In Progress',1],
 ['Streetlights not working','Street light not working on 4th Cross, dark road at night is unsafe for families.','4th Cross, Anna Nagar',11,'Assigned',2],
 ['Sewage overflow near school','Sewage overflow and blocked drain near the primary school, stagnant water breeding mosquitoes and disease risk.','Periyar Colony',9,'Under Review',-1],
 ['No water supply in colony','No water supply in the entire colony since three days. Residents urgently need water.','Lakshmi Colony',7,'In Progress',3],
 ['Big pothole on MG Road','Big pothole on MG Road near bus stop, accidents happening to two wheelers and school children.','MG Road',5,'Submitted',-1],
 ['Loud music from wedding hall','Loud music from the wedding hall disturbs residents every night.','East Street',4,'Submitted',-1],
 ['Rubbish dumping near market','Rubbish and garbage dumping, overflowing bin near market not cleared for days.','Gandhi Nagar',3,'Submitted',-1],
 ['Open manhole on main road','Open manhole on the main road, danger of accident for children and residents, urgent attention needed.','Gandhi Nagar',2,'Submitted',-1]]
 .forEach(([title,description,location,ago,st,di,res,take])=>{const w=new Date(NOW()-ago*DAY),g=createG({citizenName:'Sample Citizen',title,description,location,seed:true},w);
  if(di>=0)update(g,{department:DEPTS[di]},A,new Date(+w+.2*DAY));
  if(st!=='Submitted'&&st!=='Resolved')update(g,{status:st},A,new Date(+w+.5*DAY));
  if(st==='Resolved')update(g,{status:'Resolved',resolutionDetails:res},A,new Date(+w+take*DAY))});
 save()}

/* ---------- SLA monitoring ---------- */
const validDate=v=>v!=null&&v!==''&&Number.isFinite(+new Date(v));
const slaOK=g=>!!g.sla&&validDate(g.sla.deadline)&&Number.isFinite(+g.sla.days)&&g.sla.days>0;
/* Level used for a NEW SLA: the stored priority level; else the level of the stored priority score; else Medium (documented safe default, flagged in g.sla.basis). */
function storedLevel(g){if(SLA_DAYS[g.priorityLevel])return[g.priorityLevel,''];const p=g.priorityScore;
 if(typeof p==='number'&&Number.isFinite(p)&&p>=0&&p<=10)return[lvl(p),'stored priority score (level missing)'];return['Medium','default Medium (no usable stored priority)']}
function setSLA(g){if(slaOK(g))return;const[lv,basis]=storedLevel(g),d=SLA_DAYS[lv];/* existing valid SLA is never touched; deadline is fixed once assigned */
 g.sla={level:lv,days:d,deadline:new Date(+new Date(g.submittedAt)+d*DAY).toISOString()};if(basis)g.sla.basis=basis}
/* Closure time: resolvedAt (Resolved) or closedAt (Rejected, or recovered). null = no reliable closure time. */
const closedTime=g=>{if(open_(g))return null;const a=g.status==='Resolved'?g.resolvedAt:null;return validDate(a)?a:validDate(g.closedAt)?g.closedAt:null};
/* Recover a closure time only from the LATEST explicit "Status changed" event whose target equals the current status; never from an arbitrary last event. */
function logClosure(g){const ev=[...(Array.isArray(g.activityLog)?g.activityLog:[])].reverse().find(x=>x&&x.action==='Status changed');
 if(!ev||typeof ev.detail!=='string')return null;const m=ev.detail.match(/^(.+?)\s*→\s*(.+)$/);
 if(!m||!STAT.includes(m[1].trim())||m[2].trim()!==g.status||!validDate(ev.at)||+new Date(ev.at)<+new Date(g.submittedAt))return null;return ev.at}
function initSLA(g){setSLA(g);if(g.closedAt===undefined)g.closedAt=null;
 if(!open_(g)&&!closedTime(g)){const t=logClosure(g);if(t){g.closedAt=t;g.closedAtSource='activity log'}}}
function slaState(g,now=NOW()){const dl=+new Date(g.sla.deadline);
 if(open_(g)){const r=dl-now;return r<0?{key:'over',label:'Overdue',cls:'sla-over',ms:r,open:true}:r<=SOON?{key:'soon',label:'Due Soon',cls:'sla-soon',ms:r,open:true}:{key:'ok',label:'Within SLA',cls:'sla-ok',ms:r,open:true}}
 const c=closedTime(g);if(!c)return{key:'cna',label:'Closure Time Unavailable',cls:'sla-closed',ms:null,open:false,at:null};
 const d=dl-new Date(c);
 return d>=0?{key:'cin',label:'Closed Within SLA',cls:'sla-closed',ms:d,open:false,at:c}:{key:'cout',label:'Closed Beyond SLA',cls:'sla-closed',ms:d,open:false,at:c}}
function fmtDur(ms){const m=Math.floor(Math.abs(ms)/6e4),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return m<1?'under 1m':d?`${d}d ${h}h`:h?`${h}h ${m%60}m`:`${m}m`}
const slaBadge=s=>`<span class="badge ${s.cls}">${s.label}</span>`;
const slaTime=s=>s.open?(s.ms>=0?`<span class="${s.key==='soon'?'tm-soon':''}">${fmtDur(s.ms)} left</span>`:`<span class="tm-over">${fmtDur(s.ms)} overdue</span>`):s.ms==null?'—':`${fmtDur(s.ms)} ${s.ms>=0?'early':'late'}`;
function slaCounts(){const c={ok:0,soon:0,over:0};DB.list.filter(open_).forEach(g=>c[slaState(g).key]++);return c}
function slaCards(){const c=slaCounts();return `<div class="cards"><div class="card metric m-ok"><b>${c.ok}</b>Within SLA</div><div class="card metric m-soon"><b>${c.soon}</b>Due Soon (next 24 hours)</div><div class="card metric m-over"><b>${c.over}</b>Overdue</div></div>`}
function slaPerf(){const L=DB.list,ov=L.filter(g=>open_(g)&&slaState(g).key==='over'),cl=L.filter(g=>!open_(g)&&slaState(g).key!=='cna'),unk=L.filter(g=>!open_(g)).length-cl.length,inn=cl.filter(g=>slaState(g).key==='cin').length,od=count(ov,g=>g.department||'Unassigned');
 return `<h3 class="sec-h">SLA performance</h3><div class="cards"><div class="card metric m-over"><b>${ov.length}</b>Grievances currently overdue</div><div class="card metric"><b>${cl.length?Math.round(inn/cl.length*100)+'%':'—'}</b>Closed within SLA${cl.length?` (${inn} of ${cl.length})`:''}</div><div class="card metric"><b>${avgRes()}</b>Average resolution time</div></div>
 <div class="card"><h3>Overdue by department</h3>${ov.length?bars(od,{}):'<p class="muted">No overdue grievances.</p>'}<p class="muted sla-note">Targets: High 3 days, Medium 7 days, Low 14 days. Prototype-defined, not official standards.${unk?` ${unk} closed grievance(s) have no reliable closure time and are excluded from the within-SLA percentage.`:''}</p></div>`}
const SS={st:'active',pri:'',dept:''};
function renderSLA(){const P=$('#page');
 P.innerHTML=`<h2>SLA Monitoring</h2>${slaCards()}<p class="muted sla-note">Resolution targets: High ${SLA_DAYS.High} days, Medium ${SLA_DAYS.Medium} days, Low ${SLA_DAYS.Low} days from submission. These are prototype-defined targets, not official government standards.</p>
 <div class="filters"><select id="sst">${[['active','Active (open) grievances'],['Overdue','Overdue'],['Due Soon','Due Soon'],['Within SLA','Within SLA'],['closed','Closed (all)'],['Closed Within SLA','Closed Within SLA'],['Closed Beyond SLA','Closed Beyond SLA'],['Closure Time Unavailable','Closed – Closure Time Unavailable']].map(([k,v])=>`<option value="${k}" ${SS.st===k?'selected':''}>${v}</option>`).join('')}</select>
 <select id="spri"><option value="">All priorities</option>${['High','Medium','Low'].map(c=>`<option ${SS.pri===c?'selected':''}>${c}</option>`).join('')}</select>
 <select id="sdept"><option value="">All departments</option>${[...DEPTS,'Unassigned'].map(c=>`<option ${SS.dept===c?'selected':''}>${c}</option>`).join('')}</select></div><div class="card tbl" id="stb"></div>`;
 const fill=()=>{const rk={Overdue:0,'Due Soon':1,'Within SLA':2},now=NOW();
  const r=DB.list.map(g=>({g,s:slaState(g,now)})).filter(({g,s})=>(SS.st==='active'?s.open:SS.st==='closed'?!s.open:s.label===SS.st)&&(!SS.pri||g.priorityLevel===SS.pri)&&(!SS.dept||(g.department||'Unassigned')===SS.dept));
  r.sort((a,b)=>a.s.open&&b.s.open?rk[a.s.label]-rk[b.s.label]||new Date(a.g.sla.deadline)-new Date(b.g.sla.deadline):a.s.open?-1:b.s.open?1:(b.s.at?+new Date(b.s.at):0)-(a.s.at?+new Date(a.s.at):0));
  $('#stb').innerHTML=r.length?`<table><tr><th>ID</th><th>Grievance</th><th>Priority</th><th>Department</th><th>Submitted</th><th>SLA Deadline</th><th>Time Remaining</th><th>SLA Status</th><th>Action</th></tr>${r.map(({g,s})=>`<tr class="click" data-open="${g.id}"><td>${g.id}${g.seed?' <span class="badge">Sample</span>':''}</td><td>${esc(g.title)}</td><td>${pb(g)}</td><td>${esc(g.department||'Unassigned')}</td><td>${fd(g.submittedAt)}</td><td>${fd(g.sla.deadline)}</td><td>${slaTime(s)}</td><td>${slaBadge(s)}</td><td><button class="btn sm ghost">Open</button></td></tr>`).join('')}</table><p class="muted pager">${r.length} grievance(s)</p>`:'<p class="muted">No grievances match these filters.</p>'};
 [['sst','st'],['spri','pri'],['sdept','dept']].forEach(([id,k])=>$('#'+id).addEventListener('change',e=>{SS[k]=e.target.value;fill()}));fill()}
function slaAdmin(g){const s=slaState(g);return `<h4>SLA Monitoring</h4><dl class="kv"><dt>Assigned SLA</dt><dd>${g.sla.days} days (${g.sla.level} priority target, fixed at assignment${g.sla.basis?'; fallback used: '+esc(g.sla.basis):''})</dd><dt>SLA deadline</dt><dd>${fd(g.sla.deadline)}</dd><dt>SLA status</dt><dd>${slaBadge(s)}</dd>${s.open?`<dt>${s.ms>=0?'Time remaining':'Overdue by'}</dt><dd>${fmtDur(s.ms)}</dd>`:s.key==='cna'?'<dt>Closure</dt><dd>Closure time was not recorded, so the SLA outcome cannot be determined.</dd>':`<dt>Closure</dt><dd>Closed ${fd(s.at)}${g.closedAtSource?' (time taken from the activity log)':''}, ${fmtDur(s.ms)} ${s.ms>=0?'before the deadline (within target)':'after the deadline (beyond target)'}</dd>`}</dl>`}
function slaCitizen(g){const s=slaState(g),T={ok:['On track','sla-ok'],soon:['Due soon','sla-soon'],over:['Past target date','sla-over'],cin:['Closed within target','sla-closed'],cout:['Closed after target date','sla-closed'],cna:['Closed','sla-closed']}[s.key],
 line=s.open?(s.ms>=0?`About ${fmtDur(s.ms)} left to reach the target date.`:`The target date passed ${fmtDur(s.ms)} ago and the grievance is still open.`):s.key==='cna'?'This grievance is closed. Its closure time was not recorded, so it cannot be compared with the target date.':`Closed ${fmtDur(s.ms)} ${s.ms>=0?'before':'after'} the target date.`;
 return `<div class="card"><h3>Target resolution time</h3><dl class="kv"><dt>Target resolution date</dt><dd>${fd(g.sla.deadline)}</dd><dt>Target status</dt><dd><span class="badge ${T[1]}">${T[0]}</span></dd><dt>${s.open?'Time remaining':'Outcome'}</dt><dd>${line}</dd></dl><p class="muted hint">This is the application's target timeframe for a grievance of this priority. It is a goal, not a guarantee that the grievance will be resolved by then.</p></div>`}

/* ---------- helpers for rendering ---------- */
const pb=g=>`<span class="badge p-${g.priorityLevel}">${g.priorityLevel} ${g.priorityScore}</span>`,sb=s=>`<span class="badge s-${s.replace(/ /g,'')}">${s}</span>`;
const count=(arr,f)=>arr.reduce((o,x)=>{const k=f(x);o[k]=(o[k]||0)+1;return o},{});
function bars(o,map={}){const m=Math.max(1,...Object.values(o));return Object.keys(o).length?Object.entries(o).map(([k,v])=>`<div class="bar ${map[k]||''}"><span>${esc(k)}</span><div style="width:${v/m*55}%"></div><b>${v}</b></div>`).join(''):'<p class="muted">No data yet.</p>'}
const kw=(g,m)=>{const o=get(m);if(!o)return '—';const b=tok(o.title+' '+o.description);return [...tok(g.title+' '+g.description)].filter(x=>b.has(x)).slice(0,8).join(', ')||'—'};
const avgRes=()=>{const r=DB.list.filter(g=>g.resolvedAt);return r.length?(r.reduce((a,g)=>a+(new Date(g.resolvedAt)-new Date(g.submittedAt)),0)/r.length/DAY).toFixed(1)+' days':'—'};
function trend(id){const c=document.getElementById(id);if(!c)return;const w=c.width=c.clientWidth||500,h=c.height=180,x=c.getContext('2d'),n=8,cnt=Array(n).fill(0),now=Date.now();
 DB.list.forEach(g=>{const k=Math.floor((now-new Date(g.submittedAt))/(7*DAY));if(k>=0&&k<n)cnt[n-1-k]++});
 const m=Math.max(1,...cnt),px=i=>30+i*(w-50)/(n-1),py=v=>h-25-v*(h-50)/m;x.font='11px sans-serif';x.strokeStyle='#D9DDE3';x.beginPath();x.moveTo(25,h-25);x.lineTo(w-5,h-25);x.stroke();
 x.strokeStyle='#30263D';x.lineWidth=2.5;x.beginPath();cnt.forEach((v,i)=>i?x.lineTo(px(i),py(v)):x.moveTo(px(i),py(v)));x.stroke();
 cnt.forEach((v,i)=>{x.fillStyle='#30263D';x.beginPath();x.arc(px(i),py(v),4,0,7);x.fill();x.fillStyle='#625D69';x.fillText(v,px(i)-3,py(v)-9);x.fillText(i==n-1?'now':`-${n-1-i}w`,px(i)-10,h-8)})}
function rows(list,cols=true){return list.length?`<table><tr><th>ID</th><th>Title</th><th>Category</th><th>Location</th><th>Submitted</th><th>Priority</th><th>Department</th><th>Status</th><th></th></tr>${list.map(g=>`<tr class="click" data-open="${g.id}"><td>${g.id}${g.seed?' <span class="badge">Sample</span>':''}</td><td>${esc(g.title)}</td><td>${g.category}</td><td>${esc(g.location)}</td><td>${fd(g.submittedAt)}</td><td>${pb(g)}</td><td>${esc(g.department||'—')}</td><td>${sb(g.status)}</td><td><button class="btn sm ghost">View</button></td></tr>`).join('')}</table>`:'<p class="muted">No grievances match.</p>'}

/* ---------- citizen ---------- */
function setTab(t){TAB=t;$('#cz-submit').classList.toggle('hidden',t!=='submit');$('#cz-confirm').classList.toggle('hidden',t!=='done');$('#cz-mine').classList.toggle('hidden',t!=='mine');if(t==='mine')czStats()}
function czStats(){const ids=JSON.parse(localStorage.getItem(MINE)||'[]'),l=ids.map(get).filter(Boolean);
 $('#cz-stats').innerHTML=l.length?`<div class="cards"><div class="card metric"><b>${l.length}</b>Total submitted</div><div class="card metric"><b>${l.filter(open_).length}</b>Pending</div><div class="card metric"><b>${l.filter(g=>g.status==='Resolved').length}</b>Resolved</div></div>
 <div class="card"><h3>Status distribution</h3>${bars(count(l,g=>g.status),{Rejected:'hot',Resolved:'ok','In Progress':'amb'})}</div><div class="card" style="margin-top:14px"><h3>Recent grievances</h3>${l.slice(-6).reverse().map(g=>`<p><a href="#track" data-track="${g.id}">${g.id}</a> – ${esc(g.title)} ${sb(g.status)}</p>`).join('')}</div>`
 :'<div class="card"><p class="muted">You have not submitted any grievances from this browser yet.</p></div>'}
$('#gform').addEventListener('submit',e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target)),er=[];
 Object.keys(f).forEach(k=>f[k]=f[k].trim());
 if(f.citizenName.length<2)er.push('Enter your name.');if(f.contactNumber&&!/^\d{10}$/.test(f.contactNumber))er.push('Contact number must be 10 digits.');
 if(f.title.length<5)er.push('Title needs at least 5 characters.');if(f.description.length<20)er.push('Description needs at least 20 characters.');if(f.location.length<2)er.push('Enter a location.');
 if(f.occurredOn&&new Date(f.occurredOn)>new Date())er.push('Date of occurrence cannot be in the future.');
 $('#gerr').textContent=er.join(' ');if(er.length)return toast('Please fix the form errors',1);
 const g=createG(f);save();localStorage.setItem(MINE,JSON.stringify([...JSON.parse(localStorage.getItem(MINE)||'[]'),g.id]));e.target.reset();toast('Grievance submitted');
 showConfirm(g)});
CATS.forEach(c=>$('#gform [name=category]').insertAdjacentHTML('beforeend',`<option>${c}</option>`));
function showConfirm(g){const m=g.duplicateFlags[0];$('#cz-confirm').innerHTML=`<div class="card confirm"><p class="okmark">&#10003; Grievance received</p><h2>Your grievance has been submitted</h2><p class="muted">Keep this reference ID. You need it to track progress.</p><p class="refid">${g.id}</p>
<dl class="kv"><dt>Submitted</dt><dd>${fd(g.submittedAt)}</dd><dt>Detected category</dt><dd>${g.category}${g.classification.manual?' (needs manual review)':''}</dd><dt>Why this category</dt><dd>${esc(g.classification.why)}</dd><dt>Calculated priority</dt><dd>${pb(g)}</dd><dt>Status</dt><dd>${sb(g.status)}</dd>${m?'<dt>Note</dt><dd>A similar report already exists. Yours has been kept and flagged for officer review.</dd>':''}</dl>
<h3>What happens next</h3><ol class="next"><li>An officer reviews your grievance.</li><li>It is assigned to the responsible department.</li><li>Every update is recorded and visible with your reference ID.</li></ol>
<div class="row"><button class="btn" data-track="${g.id}">Track Grievance</button><button class="btn ghost" data-tab="submit">Submit another grievance</button></div></div>`;setTab('done')}
const STAGES=['Submitted','Under Review','Assigned','In Progress','Resolved'];
function trackView(g){const rej=g.status==='Rejected',i=STAGES.indexOf(g.status),pub=['Grievance submitted','Department assigned','Status changed','Resolution recorded'],
 ev=g.activityLog.filter(l=>pub.includes(l.action)),last=ev[ev.length-1],txt=l=>l.action==='Grievance submitted'?`Received and classified as ${g.category}`:l.detail,
 ttl=l=>l.action==='Status changed'?'Status: '+l.detail.split('→')[1].trim():l.action;
 const step=STAGES.map((st,k)=>`<div class="${rej?(k?'':'done'):k<i?'done':k===i?'cur':''}">${st}</div>`).join('')+(rej?'<div class="rejd">Rejected</div>':'');
 const pend=open_(g)?STAGES.slice(i+1).map(st=>`<li class="pend"><b>${st}</b><small>Pending</small></li>`).join(''):'';
 return `<div class="card"><h3>${g.id} – ${esc(g.title)}</h3><div class="stepper">${step}</div><dl class="kv"><dt>Reference ID</dt><dd>${g.id}</dd><dt>Category</dt><dd>${g.category}</dd><dt>Location</dt><dd>${esc(g.location)}</dd><dt>Submitted</dt><dd>${fd(g.submittedAt)}</dd><dt>Priority</dt><dd>${pb(g)}</dd><dt>Department</dt><dd>${esc(g.department||'Not yet assigned')}</dd><dt>Status</dt><dd>${sb(g.status)}</dd><dt>Last updated</dt><dd>${fd(last.at)}</dd></dl></div>${slaCitizen(g)}
 <div class="card"><h3>Latest update</h3><dl class="kv"><dt>Update</dt><dd>${esc(ttl(last))} – ${esc(txt(last))}</dd><dt>Recorded</dt><dd>${fd(last.at)}</dd><dt>Department</dt><dd>${esc(g.department||'Not yet assigned')}</dd>${g.status==='Resolved'?`<dt>Resolution</dt><dd>${esc(g.resolutionDetails)}</dd><dt>Resolved on</dt><dd>${fd(g.resolvedAt)}</dd>`:g.status==='Rejected'?`<dt>Outcome</dt><dd>This grievance was closed as rejected.${g.resolutionDetails?' '+esc(g.resolutionDetails):''}</dd>`:`<dt>Current stage</dt><dd>${g.status} – your grievance is still being processed.</dd>`}</dl></div>
 <div class="card"><h3>Progress timeline</h3><ol class="tl">${ev.map((l,k)=>`<li class="${k===ev.length-1&&open_(g)?'cur':'done'}"><b>${esc(ttl(l))}</b><small>${fd(l.at)}</small><span>${esc(txt(l))}</span></li>`).join('')}${pend}</ol></div>
 <p><a class="btn" href="#citizen" data-tab="submit">Submit a new grievance</a></p>`}
function track(id){id=id.trim().toUpperCase();const r=$('#tres');$('#tinit').classList.add('hidden');
 if(!id){r.innerHTML='<div class="card"><p class="err">Please enter your reference ID.</p></div>';return}
 if(!/^CT-\d{4}-\d{4}$/.test(id)){r.innerHTML=`<div class="card"><p class="err">"${esc(id)}" is not a valid reference ID. IDs look like CT-2026-0001.</p></div>`;return}
 r.innerHTML='<div class="card"><p class="muted">Searching…</p></div>';
 setTimeout(()=>{const g=get(id);r.innerHTML=g?trackView(g):`<div class="card"><p class="err">No grievance found with ID ${esc(id)}. Check the ID and try again.</p></div>`},250)}
$('#tform').addEventListener('submit',e=>{e.preventDefault();track($('#tid').value)});

/* ---------- admin ---------- */
const MENU=[['overview','Overview'],['all','All Grievances'],['pending','Pending Grievances'],['high','High Priority'],['sla','SLA Monitoring'],['dups','Duplicate Detection'],['depts','Department Management'],['analytics','Analytics'],['settings','Settings']];
function renderApp(){$('#menu').innerHTML=MENU.map(([k,v])=>`<a data-menu="${k}" class="${k===AP?'on':''}">${v}</a>`).join('');renderPage()}
function tableView(base,title){const l=base(),cats=[...new Set(DB.list.map(g=>g.category))];
 $('#page').innerHTML=`<h2>${title}</h2><div class="filters"><input id="fq" placeholder="Search ID, title, location" value="${esc(F.q)}">
 <select id="fcat"><option value="">All categories</option>${CATS.map(c=>`<option ${F.cat===c?'selected':''}>${c}</option>`).join('')}</select>
 <select id="fpri"><option value="">All priorities</option>${['High','Medium','Low'].map(c=>`<option ${F.pri===c?'selected':''}>${c}</option>`).join('')}</select>
 <select id="fst"><option value="">All statuses</option>${STAT.map(c=>`<option ${F.st===c?'selected':''}>${c}</option>`).join('')}</select>
 <select id="fdept"><option value="">All departments</option>${DEPTS.map(c=>`<option ${F.dept===c?'selected':''}>${c}</option>`).join('')}</select>
 <select id="fsort">${[['new','Newest first'],['old','Oldest first'],['hi','Priority high→low'],['lo','Priority low→high']].map(([k,v])=>`<option value="${k}" ${F.sort===k?'selected':''}>${v}</option>`).join('')}</select></div><div class="card tbl" id="tb"></div>`;
 const fill=()=>{const q=F.q.toLowerCase();let r=base().filter(g=>(!q||[g.id,g.title,g.location].some(x=>x.toLowerCase().includes(q)))&&(!F.cat||g.category===F.cat)&&(!F.pri||g.priorityLevel===F.pri)&&(!F.st||g.status===F.st)&&(!F.dept||g.department===F.dept));
  r.sort((a,b)=>F.sort==='old'?new Date(a.submittedAt)-new Date(b.submittedAt):F.sort==='hi'?b.priorityScore-a.priorityScore:F.sort==='lo'?a.priorityScore-b.priorityScore:new Date(b.submittedAt)-new Date(a.submittedAt));const pg=Math.max(1,Math.ceil(r.length/10));F.page=Math.min(F.page,pg-1);$('#tb').innerHTML=rows(r.slice(F.page*10,F.page*10+10))+(pg>1?`<div class="pager"><button class="btn ghost sm" data-pg="${F.page-1}" ${F.page?'':'disabled'}>Previous</button><span>Page ${F.page+1} of ${pg} · ${r.length} grievances</span><button class="btn ghost sm" data-pg="${F.page+1}" ${F.page<pg-1?'':'disabled'}>Next</button></div>`:`<p class="muted pager">${r.length} grievance(s)</p>`)};
 [['fq','q'],['fcat','cat'],['fpri','pri'],['fst','st'],['fdept','dept'],['fsort','sort']].forEach(([id,k])=>$('#'+id).addEventListener(id==='fq'?'input':'change',e=>{F[k]=e.target.value;F.page=0;fill()}));window.refill=fill;fill()}
function renderPage(){const L=DB.list,P=$('#page'),U=L.filter(open_);
 if(AP==='all')return tableView(()=>DB.list,'All Grievances');
 if(AP==='pending')return tableView(()=>DB.list.filter(open_),'Pending Grievances');
 if(AP==='high')return tableView(()=>DB.list.filter(g=>open_(g)&&g.priorityLevel==='High'),'High Priority Grievances');
 if(AP==='sla')return renderSLA();
 if(AP==='overview'){P.innerHTML=`<h2>Overview</h2><div class="cards"><div class="card metric"><b>${L.length}</b>Total Grievances</div><div class="card metric"><b>${U.length}</b>Pending Grievances</div><div class="card metric"><b>${L.filter(g=>g.status==='Resolved').length}</b>Resolved Grievances</div><div class="card metric"><b>${avgRes()}</b>Average Resolution Time</div></div>${slaCards()}
 <div class="two"><div class="card"><h3>Weekly trend (last 8 weeks)</h3><canvas id="cv" style="width:100%"></canvas></div><div class="card"><h3>By category</h3>${bars(count(L,g=>g.category))}</div>
 <div class="card"><h3>By priority</h3>${bars(count(L,g=>g.priorityLevel),{High:'hot',Medium:'amb',Low:'ok'})}</div><div class="card"><h3>Unresolved by department</h3>${bars(count(U,g=>g.department||'Unassigned'))}</div></div>
 <div class="card tbl"><h3>Critical pending grievances</h3>${rows(U.filter(g=>g.priorityLevel==='High'))}</div><div class="card tbl" style="margin-top:14px"><h3>Recent submissions</h3>${rows([...L].sort((a,b)=>new Date(b.submittedAt)-new Date(a.submittedAt)).slice(0,5))}</div>`;return trend('cv')}
 if(AP==='dups'){const fl=L.flatMap(g=>g.duplicateFlags.map(f=>({g,f})));
  P.innerHTML=`<h2>Duplicate Detection</h2><p class="muted">Threshold ${Math.round(DB.threshold*100)}% (Jaccard text similarity + category + location). Nothing is merged or deleted automatically.</p><div class="card tbl">${fl.length?`<table><tr><th>New ID</th><th>Matches</th><th>Similarity</th><th>Matching keywords</th><th>Category</th><th>Location</th><th>Reason</th><th>State</th><th>Actions</th></tr>${fl.map(({g,f},k)=>`<tr><td>${g.id}</td><td>${f.matchId}</td><td>${f.similarity}%</td><td>${esc(kw(g,f.matchId))}</td><td>${esc(f.category)}</td><td>${esc(f.location)}</td><td>${esc(f.reason)}</td><td><span class="badge ${f.state==='Confirmed'?'s-UnderReview':'s-Submitted'}">${f.state}</span></td>
  <td><button class="btn sm" data-dup="c|${g.id}|${f.matchId}">Confirm</button> <button class="btn sm ghost" data-dup="d|${g.id}|${f.matchId}">Dismiss</button> <button class="btn sm ghost" data-open="${f.matchId}">View related</button></td></tr>`).join('')}</table>`:'<p class="muted">No duplicates flagged.</p>'}</div>`;return}
 if(AP==='depts'){P.innerHTML=`<h2>Department Management</h2><div class="cards">${DEPTS.map(d=>{const a=L.filter(g=>g.department===d);return`<div class="card"><b>${d}</b><p>Assigned: ${a.length}<br>Pending: ${a.filter(open_).length} · Resolved: ${a.filter(g=>g.status==='Resolved').length}</p></div>`}).join('')}</div>
 <div class="card tbl"><h3>Reassign unresolved grievances</h3><table><tr><th>ID</th><th>Title</th><th>Priority</th><th>Department</th></tr>${U.map(g=>`<tr><td><a href="#app" data-open="${g.id}">${g.id}</a></td><td>${esc(g.title)}</td><td>${pb(g)}</td><td><select data-reassign="${g.id}"><option value="">Unassigned</option>${DEPTS.map(d=>`<option ${g.department===d?'selected':''}>${d}</option>`).join('')}</select></td></tr>`).join('')}</table></div>`;return}
 if(AP==='analytics'){const mo=count([...L].sort((a,b)=>new Date(a.submittedAt)-new Date(b.submittedAt)),g=>g.submittedAt.slice(0,7));
  P.innerHTML=`<h2>Analytics</h2><div class="two"><div class="card"><h3>By category</h3>${bars(count(L,g=>g.category))}</div><div class="card"><h3>By priority</h3>${bars(count(L,g=>g.priorityLevel),{High:'hot',Medium:'amb',Low:'ok'})}</div><div class="card"><h3>By status</h3>${bars(count(L,g=>g.status),{Rejected:'hot',Resolved:'ok','In Progress':'amb'})}</div>
  <div class="card"><h3>Department workload (unresolved)</h3>${bars(count(U,g=>g.department||'Unassigned'))}</div><div class="card"><h3>Monthly trend</h3>${bars(mo)}</div><div class="card"><h3>Weekly trend (last 8 weeks)</h3><canvas id="cv" style="width:100%"></canvas><p>Average resolution time: <b>${avgRes()}</b></p></div></div>${slaPerf()}`;return trend('cv')}
 P.innerHTML=`<h2>Settings</h2><div class="card form"><label>Duplicate similarity threshold (0.1–0.95)<input id="thr" type="number" min=".1" max=".95" step=".05" value="${DB.threshold}"></label><div><br><button class="btn" id="sthr">Save threshold</button></div></div>
 <div class="card" style="margin-top:14px"><h3>Data</h3><p class="muted">Data lives in this browser's localStorage only; it is not a shared database. Admin login is simulated.</p><button class="btn warn" id="rst">Restore original demo dataset</button> <button class="btn ghost" id="clr">Delete my submitted (non-sample) records</button></div>
 <div class="card" style="margin-top:14px"><h3>Weighted Priority Scoring Model – Customized for CivicTrack</h3><p><b>P = 0.4S + 0.3U + 0.2I + 0.1T</b></p><ul class="muted"><li><b>S – Severity</b> (1–10): category base plus danger keywords such as accident, injury, hazard.</li><li><b>U – Urgency</b> (1–10): base 4 plus urgency words such as urgent, school, hospital, night.</li><li><b>I – Impact</b> (1–10): base 3 plus signs of many people affected, such as residents, colony, children.</li><li><b>T – Time sensitivity</b> (1–10): base 2, plus 1 for every 2 days unresolved, capped at 10.</li></ul><p class="muted">High is 8–10, Medium 5–7.9, Low below 5. The weights are customised design choices, not empirically trained or optimised parameters, and this is not a trained AI model.</p></div>`}
function openDetail(id){const g=get(id);if(!g)return;const sel=(a,v,e)=>a.map(x=>`<option ${x===v?'selected':''}>${x}</option>`).join('');
 modal(`<h2>${g.id} ${g.seed?'<span class="badge">Sample</span>':''}</h2><p>${pb(g)} ${sb(g.status)}</p><dl class="kv"><dt>Title</dt><dd>${esc(g.title)}</dd><dt>Description</dt><dd>${esc(g.description)}</dd><dt>Citizen</dt><dd>${esc(g.citizenName)} ${esc(g.contactNumber)}</dd>
 <dt>Location</dt><dd>${esc(g.location)}</dd><dt>Submitted</dt><dd>${fd(g.submittedAt)}</dd><dt>Category</dt><dd>${g.category}${g.classification.manual?' ⚠ manual review':''}</dd><dt>Why</dt><dd>${esc(g.classification.why)}</dd><dt>Suggested dept.</dt><dd>${esc(g.suggestedDept)}</dd>
 ${g.duplicateOf?`<dt>Duplicate of</dt><dd><a href="#app" data-open="${g.duplicateOf}">${g.duplicateOf}</a></dd>`:''}${g.resolvedAt?`<dt>Resolved</dt><dd>${fd(g.resolvedAt)} (${((new Date(g.resolvedAt)-new Date(g.submittedAt))/DAY).toFixed(1)} days)</dd>`:''}</dl>
 ${slaAdmin(g)}
 <h4>Priority – Weighted Priority Scoring Model (Customized for CivicTrack)</h4><dl class="kv"><dt>Severity ${g.severity}</dt><dd>${esc(g.why.S)}</dd><dt>Urgency ${g.urgency}</dt><dd>${esc(g.why.U)}</dd><dt>Impact ${g.impact}</dt><dd>${esc(g.why.I)}</dd><dt>Time ${g.timeSensitivity}</dt><dd>${esc(g.why.T)}</dd><dt>Calculated</dt><dd>${g.calcScore}${g.override!=null?` · override ${g.override}`:''}</dd></dl>
 <h4>Duplicate results</h4>${g.duplicateFlags.length?g.duplicateFlags.map(f=>`<p>${f.matchId} – ${f.similarity}% (${esc(f.reason)}) · ${f.state} <a href="#app" data-open="${f.matchId}">view</a></p>`).join(''):'<p class="muted">None flagged.</p>'}
 <h4>Administrative actions</h4><div class="form"><label>Status<select id="dst">${sel(STAT,g.status)}</select></label><label>Department<select id="ddp"><option value="">Unassigned</option>${sel(DEPTS,g.department)}</select></label>
 <label>Category<select id="dct">${sel(CATS,g.category)}</select></label><label>Priority override (1–10, blank = none)<input id="dov" type="number" min="1" max="10" step=".1" value="${g.override??''}"></label>
 <label class="full">Administrative remarks<textarea id="drm" rows="2"></textarea></label><label class="full">Resolution details<textarea id="dre" rows="2">${esc(g.resolutionDetails)}</textarea></label><div><button class="btn" id="dsave">Save changes</button></div></div>
 <h4>Activity history</h4><ul class="log">${g.activityLog.map(l=>`<li><b>${esc(l.action)}</b> – ${esc(l.detail)}<br><small>${fd(l.at)} · ${esc(l.by)}</small></li>`).join('')}</ul>`);
 $('#dsave').onclick=()=>{const ov=$('#dov').value===''?null:+$('#dov').value,st=$('#dst').value,res=$('#dre').value.trim(),rm=$('#drm').value.trim();
  if(ov!==null&&(isNaN(ov)||ov<1||ov>10))return toast('Override must be between 1 and 10',1);
  if(st==='Resolved'&&!res)return toast('Enter resolution details before resolving',1);if(st==='Rejected'&&!rm&&!res)return toast('Add a remark explaining the rejection',1);
  update(g,{status:st,department:$('#ddp').value,category:$('#dct').value,override:ov,remarks:rm,resolutionDetails:res},'Administrator');save();toast('Grievance updated');openDetail(id);renderPage()}}

/* ---------- events & routing ---------- */
document.addEventListener('click',e=>{const t=e.target.closest('[data-open],[data-dup],[data-tab],[data-close],[data-menu],[data-track]');
 if(e.target.id==='modal')return closeM();if(!t)return;const d=t.dataset;
 if('close'in d)closeM();
 if(d.open){e.preventDefault();openDetail(d.open)}
 if(d.tab)setTab(d.tab);
 if(d.track){closeM();location.hash='track';$('#tid').value=d.track;track(d.track)}
 if(d.menu){AP=d.menu;F.page=0;$('#side').classList.remove('open');renderApp()}
 if(d.dup){const[a,id,m]=d.dup.split('|'),g=get(id),f=g.duplicateFlags.find(x=>x.matchId===m);
  if(a==='c'){f.state='Confirmed';g.duplicateOf=m;log(g,'Duplicate confirmed',`Linked to ${m}`,'Administrator')}else{f.state='Dismissed';log(g,'Duplicate flag dismissed',`Flag against ${m} dismissed`,'Administrator')}
  save();toast('Duplicate '+f.state.toLowerCase());renderPage()}});
document.addEventListener('change',e=>{const id=e.target.dataset.reassign;if(id){update(get(id),{department:e.target.value},'Administrator');save();toast('Department updated');renderPage()}});
document.addEventListener('click',e=>{const i=e.target.id;
 if(i==='sthr'){const v=+$('#thr').value;if(!(v>=.1&&v<=.95))return toast('Threshold must be 0.1–0.95',1);DB.threshold=v;save();toast('Threshold saved')}
 if(i==='rst')ask('Restore the original demo data? All current records will be replaced.',()=>{localStorage.removeItem(MINE);seed();toast('Demo data restored');renderApp()});
 if(i==='clr')ask('Delete all records that were submitted by users (sample records stay)?',()=>{DB.list=DB.list.filter(g=>g.seed);save();toast('Submitted records deleted');renderPage()})});
let fails=0,lockUntil=0;/* simulated sign-in: client-side only, visible in source */
$('#lform').addEventListener('submit',e=>{e.preventDefault();if(Date.now()<lockUntil){$('#lerr').textContent='Too many tries. Please wait a few seconds.';return}
 if($('#lu').value.trim()==='admin'&&$('#lp').value==='civic123'){fails=0;sessionStorage.ct_admin=1;e.target.reset();$('#lerr').textContent='';toast('Signed in');location.hash='app';route()}
 else{if(++fails>=3){lockUntil=Date.now()+15000;fails=0}$('#lerr').textContent='Wrong username or password.';toast('Sign-in failed',1)}});
$('#page').addEventListener('click',e=>{const b=e.target.closest('[data-pg]');if(b&&!b.disabled){F.page=+b.dataset.pg;window.refill&&window.refill()}});
document.addEventListener('click',e=>{const a=e.target.closest('[data-scroll]');if(!a)return;e.preventDefault();const go=()=>document.getElementById(a.dataset.scroll)?.scrollIntoView({behavior:'smooth'});if(location.hash&&location.hash!=='#landing'){location.hash='landing';setTimeout(go,300)}else go()});
$('#logout').onclick=()=>{sessionStorage.removeItem('ct_admin');location.hash='landing'};
$('#burger').onclick=()=>$('#side').classList.toggle('open');
function route(){let h=location.hash.slice(1)||'landing';if(!document.getElementById(h)||!document.getElementById(h).classList.contains('view'))h='landing';
 if(h==='admin'&&sessionStorage.ct_admin)h='app';if(h==='app'&&!sessionStorage.ct_admin)h='admin';
 $$('.view').forEach(v=>v.classList.toggle('hidden',v.id!==h));window.scrollTo(0,0);if(h==='app')renderApp();if(h==='citizen')setTab(TAB==='done'?'submit':TAB)}
window.addEventListener('hashchange',route);load();route();
/* SLA states change with time, so refresh time-driven admin pages every minute (not while a dialog is open) */
setInterval(()=>{if(sessionStorage.ct_admin&&!$('#app').classList.contains('hidden')&&$('#modal').classList.contains('hidden')&&['overview','sla','analytics'].includes(AP))renderPage()},6e4);
