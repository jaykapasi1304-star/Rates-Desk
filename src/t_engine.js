const E = require('./engine.js');
const out = {};
out.ncdf = [-6,-3,-1.5,-0.3,0,0.7,2.2,5].map(E.ncdf);
out.ninv = [1e-6,0.01,0.3,0.5,0.9,0.999].map(E.ninv);
// option roundtrips
out.iv = { blk: E.impliedVol('black', E.black(0.04,0.045,0.2,1.5,1), 0.04,0.045,1.5,1), bach: E.impliedVol('normal', E.bach(0.04,0.03,0.011,2,-1),0.04,0.03,2,-1) };
// Vasicek / CIR zero-coupon prices
const vp={a:0.025,b:0.5,s:0.1,r0:0.0296}; out.vas=[1,2,5,10].map(T=>E.vas.P(vp,T));
const cp={al:0.025,be:1.2,s:0.15,r0:0.03}; out.cir=[1,2,5,10].map(T=>E.cir.P(cp,T));
// HW bond option on flat 4% continuous curve
const flat=E.flatCurve(0.04); const hw=E.hw(flat,0.1,0.01); out.hwzbo=[hw.zbo(2,5,0.88,1),hw.zbo(2,5,0.88,-1)];
out.vaszbo=E.vas.zbo(vp,2,5,0.85,1).price;
// day counts
const d=E.parseDate;
out.dc = {
 isda:E.yf('ACT/ACT ISDA',d('2026-12-01'),d('2028-03-15')),
 b30:E.yf('30/360',d('2026-01-31'),d('2026-03-31')),
 b30b:E.yf('30/360',d('2026-01-30'),d('2026-03-31')),
 e30:E.yf('30E/360',d('2026-01-31'),d('2026-03-31')),
 e30b:E.yf('30E/360',d('2026-02-28'),d('2026-08-31')),
};
// bond: UST 4.5% 15-Nov-2036, settle 2-Dec-2026, ytm 5.1%
const bd=E.bond({settle:d('2026-12-02'),maturity:d('2036-11-15'),cpn:0.045,months:6,dc:'ACT/ACT ICMA'});
const rk=bd.risk(0.051); out.bond={accrued:bd.accrued, dirty:rk.dirty, clean:rk.clean, mod:rk.mod, conv:rk.conv, ytmBack: bd.ytm(rk.clean)};
// G-sec 6.94% 30E/360 semi, maturity 2036-06-15, settle 2026-12-02, ytm 7.32%
const g=E.bond({settle:d('2026-12-02'),maturity:d('2036-06-15'),cpn:0.0694,months:6,dc:'30E/360'}); const gr=g.risk(0.0732); out.gsec={accrued:g.accrued, clean:gr.clean, dirty:gr.dirty};
// OIS bootstraps (synthetic quotes) for QuantLib comparison
const val=d('2026-12-01');
const usq=[['1M',3.90],['3M',3.95],['6M',4.05],['1Y',4.20],['2Y',4.35],['3Y',4.40],['5Y',4.45],['10Y',4.60],['30Y',4.75]].map(([t,r])=>({tenor:t,rate:r,kind:'ois'}));
const US={...E.markets.US, curve:{...E.markets.US.curve, kind:'ois', quotes:usq}};
const cu=E.buildCurve(US,val,{}); out.usBoot={err:Math.max(...cu.insts.map(i=>Math.abs(i.err))), dfs: [0.5,1,2,5,10,20,30].map(t=>cu.curve.df(t))};
const inq=[['1M',5.32],['3M',5.50],['6M',5.73],['9M',5.94],['1Y',6.10],['2Y',6.34],['3Y',6.48],['5Y',6.66]].map(([t,r])=>({tenor:t,rate:r,kind:'ois'}));
const IN=E.markets.IN; const ci=E.buildCurve(IN,val,{quotes:inq}); out.inBoot={err:Math.max(...ci.insts.map(i=>Math.abs(i.err))), dfs:[0.25,0.5,0.75,1,2,3,5].map(t=>ci.curve.df(t))};
// starter curves all markets
out.starter={}; for (const k of ['US','IN','EU','UK']) { const b=E.buildCurve(E.markets[k],val,{}); out.starter[k]={n:b.insts.length, err:Math.max(...b.insts.map(i=>Math.abs(i.err))), z10:b.curve.zero(10), z2:b.curve.zero(2)}; }
// swap par vs telescoped
const sw=E.swap(cu.curve,US,val,{months:60,payer:true,notional:1e7}); out.swap={par:sw.par, tele:sw.telescoped, A:sw.A, n:sw.fixed.length};
// notes checks
out.checks=E.notesChecks().map(c=>[c.id,c.tool]);
// NS fit on a smooth synthetic curve
const xs=[0.25,0.5,1,2,3,5,7,10,20,30]; const tq={b0:0.045,b1:-0.012,b2:0.02,tau:1.8}; const ys=xs.map(x=>E.ns.yNS(tq,x)+ (x===5?0.0003:0));
out.ns=E.ns.fit(xs,ys,'NS'); out.sv=E.ns.fit(xs,ys,'SV');
// PDE vs closed form
out.pde={vas:[E.pdeZCB('vasicek',vp,5,0.0296), E.vas.P(vp,5)], cir:[E.pdeZCB('cir',cp,5,0.03), E.cir.P(cp,5)]};
// simulation sanity
const sv=E.simulate('vasicek',vp,{T:2,steps:200,paths:20000,seed:3}); let m=0; for(const v of sv.term)m+=v; m/=sv.term.length; let vv=0; for(const v of sv.term) vv+=(v-m)**2; vv/=sv.term.length-1;
out.simV={mean:m, meanA:E.vas.mean(vp,2), var:vv, varA:E.vas.vari(vp,2), P:sv.P, se:sv.se, PA:E.vas.P(vp,2)};
const sc=E.simulate('cir',cp,{T:2,steps:100,paths:20000,seed:4}); m=0; for(const v of sc.term)m+=v; m/=sc.term.length; vv=0; for(const v of sc.term) vv+=(v-m)**2; vv/=sc.term.length-1;
out.simC={mean:m, meanA:E.cir.mean(cp,2), var:vv, varA:E.cir.vari(cp,2), P:sc.P, se:sc.se, PA:E.cir.P(cp,2)};
const cp2={al:0.025,be:0.5,s:0.3,r0:0.03}; const sc2=E.simulate('cir',cp2,{T:2,steps:100,paths:20000,seed:9}); m=0; for(const v of sc2.term)m+=v; m/=sc2.term.length;
out.simC2={mean:m, meanA:E.cir.mean(cp2,2), P:sc2.P, se:sc2.se, PA:E.cir.P(cp2,2), feller:E.cir.feller(cp2)};
// LMM vs Rebonato-Black
out.lmm=E.lmm(E.flatCurve(0.04),{T0:2,n:5,d:1,vol:0.2,beta:0.1,K:NaN,paths:6000,seed:5});
// HJM martingale test
const hj=E.hjm(cu.curve,{s:0.01,b:0.1,horizon:10,h:1/12,paths:400,drift:true}); const hj0=E.hjm(cu.curve,{s:0.01,b:0.1,horizon:10,h:1/12,paths:400,drift:false});
out.hjm=hj.test.filter(x=>[1,5,10].includes(Math.round(x.T))).map(x=>[x.T,x.mc,x.mkt]); out.hjm0=hj0.test.filter(x=>[1,5,10].includes(Math.round(x.T))).map(x=>[x.T,x.mc,x.mkt]);
// CDS bootstrap
const cds=E.credit.cdsBootstrap(E.flatCurve(0.04),[{T:1,bp:80},{T:3,bp:120},{T:5,bp:150},{T:10,bp:180}],0.4); out.cds=cds.res;
// compounded RFR no lookback equals forward
const cr=E.compoundRFR(cu.curve,US,val,d('2027-03-01'),d('2027-06-01'),{}); const cr2=E.compoundRFR(cu.curve,US,val,d('2027-03-01'),d('2027-06-01'),{lookback:2}); out.rfr={r:cr.rate,f:cr.fwd,lb:cr2.rate};
// GK duality
out.gk=E.gk(94.2,95,0.5,0.06,0.042,0.06);
// caplet single check
const capp=E.capFloor(E.flatCurve(0.04),US,val,{start:d('2027-03-03'),months:3,freqMonths:3,dc:'ACT/360',K:0.04,notional:1e6,isCap:true,model:'black',vol:0.2,rateType:'forward',includeFirst:true});
out.cap=capp.rows[0];
console.log(JSON.stringify(out,null,1));
