// IMED best-candidate evidence ranker, read-only; does not register invoices or certify XML.

// Deliberately chooses one leading candidate even with one shared attribute, while preserving audit evidence.

function normalize(v) {
  const p='۰۱۲۳۴۵۶۷۸۹', a='٠١٢٣٤٥٦٧٨٩';
  return String(v??'').replace(/[۰-۹]/g,c=>String(p.indexOf(c))).replace(/[٠-٩]/g,c=>String(a.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim();
}

function first(r, keys) {
  for (const k of keys) if (r?.[k]!==undefined && r[k]!==null && String(r[k]).trim()!=='') return r[k];
  return '';
}

function textSimilarity(a,b) {
  a=normalize(a); b=normalize(b);
  if (!a||!b) return null;
  if(a===b) return 1;
  if(a.length>3&&b.length>3&&(a.includes(b)||b.includes(a))) return .88;
  const x=new Set(a.split(' ')),y=new Set(b.split(' '));
  const common=[...x].filter(s=>y.has(s)).length;
  const token=common/Math.max(1,new Set([...x,...y]).size);
  const pairs=t=>new Set([...Array(Math.max(0,t.length-1))].map((_,i)=>t.slice(i,i+2)));
  const pa=pairs(a),pb=pairs(b); const bi=[...pa].filter(t=>pb.has(t)).length/Math.max(1,Math.max(pa.size,pb.size));
  return Math.max(token,bi*.85);
}

function quantity(v) {
  const p='۰۱۲۳۴۵۶۷۸۹', a='٠١٢٣٤٥٦٧٨٩';
  const s=String(v??'').replace(/[۰-۹]/g,c=>String(p.indexOf(c))).replace(/[٠-٩]/g,c=>String(a.indexOf(c)))
    .replace(/[,،٬\s]/g,'').replace(/٫/g,'.');
  if(!/^\d+(?:\.\d+)?$/.test(s))return null;
  const x=Number(s);
  return Number.isFinite(x)&&x>0?x:null;
}

function jalaliDay(v) {
  const p='۰۱۲۳۴۵۶۷۸۹', a='٠١٢٣٤٥٦٧٨٩';
  const s=String(v??'').replace(/[۰-۹]/g,c=>String(p.indexOf(c))).replace(/[٠-٩]/g,c=>String(a.indexOf(c))).replace(/\s/g,'').replace(/-/g,'/');
  const m=s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if(!m)return null;
  const y=+m[1],mo=+m[2],d=+m[3];
  if(y<1300||y>1500||mo<1||mo>12||d<1||d>(mo<=6?31:mo<=11?30:30))return null;
  const base=y-(y>=0?474:473);
  const ey=474+((base%2820)+2820)%2820;
  return d+(mo<=7?(mo-1)*31:(mo-1)*30+6)+Math.floor((ey*682-110)/2816)+(ey-1)*365+Math.floor(base/2820)*1029983;
}

function pairScore(source, target) {
  const proof=[], contradictions=[]; let score=0,maxPossible=0;
  const rules=[
    ['نام کالا',['item_name','product_name','name','نام کالا'],['item_name','product_name','description','name','شرح کالا'],32],
    ['مدل',['model','مدل'],['model','مدل'],20],
    ['سایز',['size','سایز'],['size','سایز'],14],
    ['برند',['brand','برند'],['brand','برند'],12],
    ['تأمین‌کننده',['supplier','issuer','تأمین کننده'],['supplier','issuer','تأمین کننده'],9],
    ['کد کالا',['product_code','کد کالا'],['product_code','کد کالا'],17]
  ];
  for(const [label,sk,tk,weight] of rules){
    const a=first(source,sk),b=first(target,tk);
    if(!normalize(a)||!normalize(b))continue;
    const sim=textSimilarity(a,b); maxPossible+=weight;
    if(sim>=.3){const pts=weight*sim;score+=pts;proof.push({field:label,score:+pts.toFixed(1),source:String(a),target:String(b)});}
    else if(['مدل','سایز','برند','کد کالا'].includes(label))contradictions.push(label+' متفاوت');
  }
  const q1=quantity(first(source,['qty','quantity','count','تعداد','تعداد توزیع']));
  const q2=quantity(first(target,['qty','quantity','count','تعداد','تعداد ورود']));
  if(q1!==null&&q2!==null){maxPossible+=35;const rel=Math.abs(q1-q2)/Math.max(q1,q2);const pts=rel===0?35:rel<=.03?17:rel<=.1?8:0;score+=pts;if(pts)proof.push({field:'تعداد',score:pts,source:q1,target:q2});else contradictions.push('تعداد متفاوت');}
  const p1=quantity(first(source,['unit_price_rial','unit_price','price','فی ریالی']));
  const p2=quantity(first(target,['unit_price_rial','unit_price','price','فی ریالی']));
  if(p1!==null&&p2!==null){maxPossible+=18;const rel=Math.abs(p1-p2)/Math.max(p1,p2);const pts=rel===0?18:rel<=.01?15:rel<=.05?7:0;score+=pts;if(pts)proof.push({field:'فی ریالی',score:pts,source:p1,target:p2});else contradictions.push('فی ریالی متفاوت');}
  const d1=jalaliDay(first(source,['distribution_date','issue_date','date','تاریخ توزیع','تاریخ صدور']));
  const d2=jalaliDay(first(target,['receipt_date','purchase_date','date','تاریخ سند','تاریخ ورود']));
  if(d1!==null&&d2!==null){maxPossible+=18;const delta=Math.abs(d1-d2);const pts=delta===0?18:delta<=2?13:delta<=7?4:0;score+=pts;if(pts)proof.push({field:'تاریخ',score:pts,days_difference:delta});else contradictions.push('اختلاف تاریخ '+delta+' روز');}
  return {score:+score.toFixed(2),comparableScore:+(score/Math.max(maxPossible,1)*100).toFixed(1),proof,contradictions};
}

function chooseBestMatches(sources,targets,opts={}) {
  if(!Array.isArray(sources)||!Array.isArray(targets))throw Error('sources and targets must be arrays');
  const sourceId=(s,i)=>String(first(s,['_id','id','line_id','document_no','inventory_code'])||i);
  const targetId=(s,i)=>String(first(s,['_id','id','line_id','receipt_id','purchase_no'])||i);
  const used=new Map(),output=[];
  for(let i=0;i<sources.length;i++){
    const src=sources[i];const qty=quantity(first(src,['qty','quantity','count','تعداد','تعداد توزیع']));
    const candidates=targets.map((t,j)=>({index:j,id:targetId(t,j),...pairScore(src,t)})).filter(c=>c.proof.length>0).sort((a,b)=>b.score-a.score||b.comparableScore-a.comparableScore||a.id.localeCompare(b.id));
    let best=candidates[0]||null, allocation=null;
    for(const c of candidates){
      const available=quantity(first(targets[c.index],['qty','quantity','count','تعداد','تعداد ورود']));
      if(!opts.respectCapacity||qty===null||available===null||available-(used.get(c.id)||0)>=qty){best=c;allocation=qty;break;}
    }
    let blocked=false;
    if(best&&opts.respectCapacity&&qty!==null&&allocation===null)blocked=true;
    if(best&&opts.respectCapacity&&allocation!==null){used.set(best.id,(used.get(best.id)||0)+allocation);}
    output.push({source_id:sourceId(src,i),selected_target_id:best?.id||null,selection:'بهترین پیشنهاد',score:best?.score??0,comparable_score:best?.comparableScore??0,evidence:best?.proof??[],differences:best?.contradictions??[],candidate_count:candidates.length,allocated_quantity:blocked?0:allocation,capacity_blocked:blocked,needs_source_review:!best||blocked||best.proof.length<2});
  }
  return output;
}

function splitReceiverRows(rows) {
  const verified=[],review=[];
  for(const row of rows){
    const code=normalize(first(row,['receiver_code','ReceiverCode']));
    const type=normalize(first(row,['type_id','TypeID']));
    const checked=row.receiver_verified===true && row.receiver_identity_verified===true;
    if(checked&&/^\d+$/.test(code)&&!/^0+$/.test(code)&&/^\d+$/.test(type))verified.push(row);
    else review.push({...row,review_reason:!checked?'کد و هویت گیرنده تأیید قطعی ندارند':'کد یا نوع گیرنده نامعتبر است'});
  }
  return {verified,review};
}

export {normalize, textSimilarity, pairScore, chooseBestMatches, splitReceiverRows};
