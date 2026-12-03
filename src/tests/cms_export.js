// CMS cap check data: (1) a flat-normal-vol market for QuantLib's LinearTsrPricer, (2) the desk's own caplet inputs with the real SABR cube
global.RL=require('../engine.js'); for (const f of ['rd_core','rd_data','rd_vol','rd_book']) require('../'+f+'.js'); const RD=global.RD, fs=require('fs');
const book=RD.SAMPLE.book.map(t=>({...t,tradeDate:RD.SAMPLE.tradeDate})), mk=JSON.parse(JSON.stringify(RD.PRESETS)), fixings={EUR:RD.EUR_FIXINGS}, val=RL.parseDate(RD.VAL0), t6=book.find(t=>t.id==='T6');
const flat=JSON.parse(JSON.stringify(mk)); flat.USD.vol.beta=0; flat.USD.vol.atm=flat.USD.vol.atm.map(r=>r.map(()=>100)); flat.USD.vol.sabr.nu=flat.USD.vol.sabr.nu.map(r=>r.map(()=>0)); flat.USD.vol.sabr.rho=flat.USD.vol.sabr.rho.map(r=>r.map(()=>0));
const e=RD.exportForPython({val:RD.VAL0, markets:flat, fixings, book:[t6]}); e.browser.pv.T6.flatVolBp=100; fs.writeFileSync('/tmp/cms_flat.json',JSON.stringify(e));
const ev=RD.env(mk,val,{fixings}), mkt=ev.mkts.USD, cube=ev.cubes.USD, r=RD.resolve(t6,mk.USD);
const c=RD.cmsLeg(mkt,cube,{ index:t6.index, startDate:r.start, tenor:t6.tenor, cmsTenor:t6.cmsTenor, freqMonths:t6.freqMonths, leg:t6.leg, K:t6.K, notional:t6.notional, long:t6.long!==false, a:t6.a });
const out={ pv:c.pv, K:t6.K/100, N:t6.notional, shift:cube.cfg.shift, rows:c.rows.map(x=>({ ...x, s:RL.iso(x.s), e:RL.iso(x.e), fix:RL.iso(x.fix), sabr: x.Tf>0? cube.sabrAt(x.Tf, x.L, x.S0): null, atm: x.Tf>0? cube.atmN(x.Tf,x.L): null, sw:null })) };
fs.writeFileSync('/tmp/cms_smile.json',JSON.stringify(out)); console.log('flat T6', e.browser.pv.T6.pv.toFixed(2), 'smile T6', c.pv.toFixed(2));
