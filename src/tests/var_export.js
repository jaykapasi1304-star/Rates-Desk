// Export a sample of full-revaluation VaR scenarios for the independent Python/QuantLib check (pykit/var_check.py).
// For each sampled day: the per-quote shifts the engine applied, the vol and FX moves, the engine's PV per trade, and a
// Rates Desk export of the same market with the shifts written into the quotes (so QuantLib rebuilds the curves itself).
global.RL=require('../engine.js'); for (const f of ['rd_core','rd_data','rd_vol','rd_book','rd_xva','rd_fund','rd_life','rd_feed','rd_model','rd_mdesk','rd_var']) require('../'+f+'.js');
const RD=global.RD, fs=require('fs'), out=process.argv[2]||'/tmp/var_check', W=+(process.argv[3]||500);
const book=RD.SAMPLE.book.map(t=>({...t,tradeDate:RD.SAMPLE.tradeDate})), mk=JSON.parse(JSON.stringify(RD.PRESETS)), fixings={EUR:JSON.parse(JSON.stringify(RD.EUR_FIXINGS))}, val=RL.parseDate(RD.VAL0);
// past overnight fixings written out at the engine's own proxy (the base overnight quote), so an export with edited quotes keeps them fixed too
{ const b=RD.env(mk,val,{fixings}); for (const c of Object.keys(mk)) { const m=b.mkts[c], q=m.curves[m.discId].def.quotes.find(x=>x.type==='depo'&&/^ON$/i.test(x.tenor)), r=q?q.rate:m.disc.fwd(0)*100;
  fixings[c]=fixings[c]||{}; fixings[c].OIS=fixings[c].OIS||{}; for (let d=val-40; d<val; d++) { const k=RL.iso(d); if (!(k in fixings[c].OIS)) fixings[c].OIS[k]=r; } } }
const ld=k=>JSON.parse(fs.readFileSync('../data/hist_'+k+'.json','utf8')), H={USD:ld('usd').sets, EUR:ld('eur').sets, GBP:ld('gbp').sets, FX:ld('fx').sets};
const ccys=[...new Set(book.map(t=>t.ccy))], A=RD.varAlign(H,ccys), map=RD.varMap(A,mk,val,ccys), n=A.dates.length, idx=[]; for(let i=n-W;i<n;i++) idx.push(i);
const sc=RD.varScen(A,map,idx,1,{lambda:0.97});
const base=RD.value(book,RD.env(mk,val,{fixings})), pv0=Object.fromEntries(base.rows.map(r=>[r.id,r.pv])), sig={}; base.rows.forEach(r=>{ if(r.sigma) sig[r.id]=r.sigma; });
let t0=Date.now(); const res=RD.varRun({book,markets:mk,val,fixings,ccys,sig,scen:sc,volOn:true}); console.log('reval s',((Date.now()-t0)/1000).toFixed(1));
const P=sc.map((s,k)=>RD.varPnl(book,mk,pv0,s,res[k],{fxOn:true})), tot=P.map(p=>p.tot);
const order=tot.map((v,k)=>[v,k]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]); let seed=7; const rnd=()=>{ seed=(seed*1103515245+12345)%2147483648; return seed/2147483648; };
const pick=new Set([...order.slice(0,10), order[order.length-1], 0, sc.length-1]); while(pick.size<34) pick.add(Math.floor(rnd()*sc.length));
const shifted=(s, volOn)=>{ const m=JSON.parse(JSON.stringify(mk)); for (const c of ccys) { (m[c].curves||[]).forEach(cv=>{ const a=s.S[c]&&s.S[c][cv.id]; if(!a) return; cv.quotes=cv.quotes.map((q,qi)=>q.off?q:RD.shiftQuote(q,a[qi])); });
    if (volOn && s.vol[c]) m[c].vol.atm=m[c].vol.atm.map(r=>r.map(v=>v*(1+s.vol[c]))); } return m; };
const shBook=(s)=>book.map(t=>RD.VOL_TYPES.has(t.type)&&isFinite(+t.volBp)&&+t.volBp>0&&s.vol[t.ccy]?{...t,volBp:+t.volBp*(1+s.vol[t.ccy])}:t);
const quoteY={}; for (const [c,cvs] of Object.entries(map)) quoteY[c]=Object.fromEntries(cvs.map(cv=>[cv.id,cv.quotes.map(q=>q.y)]));
const sum={ val:RD.VAL0, W, dates:sc.map(s=>s.d), tot, var99:RD.varTail(tot,0.99), es975:RD.varTail(tot,0.975), var95:RD.varTail(tot,0.95), map:Object.fromEntries(Object.entries(map).map(([c,v])=>[c,v.map(x=>({id:x.id,role:x.role,prim:x.prim,sec:x.sec}))])), quoteY, samples:[] };
let worstGap=0;
for (const k of [...pick].sort((a,b)=>a-b)) { const s=sc[k];
  const e1=RD.exportForPython({val:RD.VAL0, markets:shifted(s,false), fixings, book}), e2=RD.exportForPython({val:RD.VAL0, markets:shifted(s,true), fixings, book:shBook(s)});
  const gap=Object.fromEntries(book.map(t=>[t.id,[res[k].h[t.id]-e1.browser.pv[t.id].pv, res[k].v[t.id]!==undefined?res[k].v[t.id]-e2.browser.pv[t.id].pv:null]]));
  Object.values(gap).forEach(([a,b])=>{ worstGap=Math.max(worstGap,Math.abs(a||0),Math.abs(b||0)); });
  fs.writeFileSync(`${out}/scen_${k}_held.json`,JSON.stringify(e1)); fs.writeFileSync(`${out}/scen_${k}_vol.json`,JSON.stringify(e2));
  sum.samples.push({ k, d:s.d, d0:s.d0, S:Object.fromEntries(Object.entries(s.S).map(([c,o])=>[c,Object.fromEntries(Object.entries(o).map(([id,a])=>[id,Array.from(a)]))])), vol:s.vol, fxr:s.fxr, h:res[k].h, v:res[k].v, pnl:P[k], gap }); }
fs.writeFileSync(`${out}/base.json`,JSON.stringify(RD.exportForPython({val:RD.VAL0, markets:mk, fixings, book})));
fs.writeFileSync(`${out}/summary.json`,JSON.stringify(sum));
console.log('samples',sum.samples.length,'VaR99',sum.var99.var.toFixed(0),'ES975',sum.es975.es.toFixed(0),'max |engine PV − PV from edited quotes|',worstGap.toExponential(2));
