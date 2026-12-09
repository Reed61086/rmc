const {test} = require('node:test');
const assert = require('node:assert/strict');
const {lookupPlf, refinanceAvailability, resolveFhaHecmCap, calculateEstimate} = require('../hecm.js');
test('HUD table reproduces independent cells and nearest eighth rounding', () => {
  for (const [age, rate, expected] of [[62,3,.524],[79,6.625,.450],[79,6.78,.444],[79,6.875,.439],[99,6.75,.699],[62,18.875,.068]]) {
    assert.equal(lookupPlf(age,rate).factor,expected);
  }
  assert.equal(lookupPlf(79,6.78).lookupRate,6.75);
  assert.equal(lookupPlf(79,6.8125).lookupRate,6.875);
  for (const args of [[61,6],[100,6],[79,2.9],[79,19],[NaN,6]]) assert.throws(()=>lookupPlf(...args));
});
test('RMI borrower fixture reconciles principal limit, repairs and first year', () => {
  const r=calculateEstimate({age:79,value:300000,oneYear:4.15,tenYear:4.78,margin:2,payoff:80000,fees:2459,repairs:6000,repairFee:0,mode:'standard',estimateDate:'2026-12-09'});
  assert.equal(r.initialRate,6.15); assert.equal(r.expectedRate,6.78);
  assert.equal(r.factor,.444); assert.equal(r.principalLimit,133200);
  assert.equal(r.repairReserve,9000); assert.equal(r.closingCosts,13459);
  assert.equal(r.mandatoryObligations,102459); assert.equal(r.disbursementLimit,115779);
  assert.equal(r.netAvailable,30741); assert.equal(r.firstYearCash,13320);
});
test('first-year branches cap cash, preserve shortages and separate reserves', () => {
  for(const [obligations,cash,shortage] of [[20000,40000,0],[70000,10000,0],[95000,5000,0],[105000,0,5000]]) {
    const r=refinanceAvailability(100000,obligations);
    assert.equal(r.firstYearCash,cash); assert.equal(r.shortage,shortage);
    assert.ok(r.disbursementLimit<=100000);
  }
});
test('repair fee is explicit, bounded, and counted once; purchase rejects reserve', () => {
  const input={age:79,value:300000,oneYear:4.15,tenYear:4.78,margin:2,payoff:80000,fees:2459,repairs:6000,repairFee:90,mode:'standard',estimateDate:'2026-12-09'};
  const r=calculateEstimate(input);
  assert.equal(r.closingCosts,13549); assert.equal(r.netAvailable,30651);
  assert.equal(r.firstYearCash,13320);
  assert.throws(()=>calculateEstimate({...input,repairFee:91}));
  assert.throws(()=>calculateEstimate({...input,mode:'h4p'}));
  assert.throws(()=>calculateEstimate({...input,repairs:-1}));
});
test('selects the HUD cap by case assignment date at both year boundaries', () => {
  for (const [date,year,cap] of [['2025-12-31',2025,1209750],['2026-01-01',2026,1249125],['2026-12-31',2026,1249125],['2027-01-01',2027,1283100]]) {
    assert.deepEqual(resolveFhaHecmCap(date,'2025-01-01'),{year,cap,date,assumed:false});
  }
  assert.deepEqual(resolveFhaHecmCap('','2027-01-01'),{year:2027,cap:1283100,date:'2027-01-01',assumed:true});
  for (const date of ['2027-02-29','2026-04-31','2027-1-01','2027-13-01',null]) assert.throws(()=>resolveFhaHecmCap(date),/valid FHA case assignment date/);
  assert.throws(()=>resolveFhaHecmCap('2024-12-31'),/No verified FHA HECM cap for 2024/);
  assert.throws(()=>resolveFhaHecmCap('','2028-01-01'),/No verified FHA HECM cap for 2028/);
});
test('refinance and purchase apply the same cap and preserve lower-value calculations', () => {
  const input={age:79,oneYear:4.15,tenYear:4.78,margin:2,fees:2459};
  for (const mode of ['standard','h4p']) {
    for (const [date,cap,middle] of [['2026-12-31',1249125,1249125],['2027-01-01',1283100,1260000]]) {
      for (const [value,mca] of [[1350000,cap],[1260000,middle],[700000,700000]]) {
        const r=calculateEstimate({...input,mode,value,caseAssignmentDate:date});
        assert.equal(r.fhaLimit.cap,cap);
        assert.equal(r.maxClaimAmount,mca);
        assert.equal(r.principalLimit,Math.round(mca*.444));
        assert.equal(r.ufmip,Math.round(mca*.02));
        assert.equal(mode==='h4p'?r.requiredInvestment:r.netAvailable,
          mode==='h4p'?value-r.principalLimit+r.ufmip+6000:r.principalLimit-r.ufmip-6000-input.fees);
      }
    }
  }
});
