/* Pure calculation path used by the calculator, report and regression tests. */
(function(root, factory) {
  if(typeof module==='object' && module.exports) module.exports=factory(require('./data/hud-plf.js'));
  else root.Hecm=factory(root.HudPlfData);
})(globalThis, function(table) {
  'use strict';
  // HUD FHA case-assignment calendar years. Do not silently reuse a cap for an unlisted year.
  // https://www.hud.gov/program_offices/housing/sfh/hecm/
  // https://www.hud.gov/news/hud-no-26-103
  const fhaHecmCaps=Object.freeze({2025:1209750,2026:1249125,2027:1283100});
  const pacificDateFormatter=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
  function currentPacificDate() {
    const parts=pacificDateFormatter.formatToParts(new Date());
    return ['year','month','day'].map(type=>parts.find(part=>part.type===type).value).join('-');
  }
  function resolveFhaHecmCap(caseAssignmentDate='', estimateDate) {
    const assumed=caseAssignmentDate==='';
    const date=assumed?(estimateDate===undefined?currentPacificDate():estimateDate):caseAssignmentDate;
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Enter a valid FHA case assignment date.');
    const parsed=new Date(date+'T00:00:00Z');
    if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date) throw Error('Enter a valid FHA case assignment date.');
    const year=Number(date.slice(0,4));
    const cap=fhaHecmCaps[year];
    if(cap===undefined) throw Error('No verified FHA HECM cap for '+year+'. Supported years: '+Object.keys(fhaHecmCaps).join(', ')+'.');
    return {year,cap,date,assumed};
  }
  function lookupPlf(age, expectedRate) {
    if(!table || !Number.isInteger(age) || age<table.minAge || age>table.maxAge || !Number.isFinite(expectedRate) || expectedRate<3 || expectedRate>18.875) {
      throw Error('HUD lookup requires an age from 62–99 and expected rate from 3%–18.875%.');
    }
    const eighth=Math.round((expectedRate + Number.EPSILON)*8);
    const factor=table.rows[age-table.minAge]?.[eighth-table.minEighth];
    if(!Number.isFinite(factor)) throw Error('The official HUD table entry is unavailable.');
    return {factor,lookupRate:eighth/8,tableVersion:table.version};
  }
  function refinanceAvailability(principalLimit, mandatoryObligations) {
    if(!Number.isFinite(principalLimit) || !Number.isFinite(mandatoryObligations) || principalLimit<0 || mandatoryObligations<0) throw Error('Invalid obligations.');
    const netAvailable=Math.round(principalLimit-mandatoryObligations);
    const disbursementLimit=Math.round(Math.min(principalLimit,Math.max(principalLimit*.6,mandatoryObligations+principalLimit*.1)));
    return {netAvailable,disbursementLimit,firstYearCash:Math.max(0,Math.min(netAvailable,Math.round(disbursementLimit-mandatoryObligations))),shortage:Math.max(0,-netAvailable)};
  }
  function calculateEstimate({age,value,oneYear,tenYear,margin,payoff=0,fees=0,repairs=0,repairFee=0,mode='standard',caseAssignmentDate,estimateDate}) {
    for(const amount of [value,oneYear,tenYear,margin,payoff,fees,repairs,repairFee]) if(!Number.isFinite(amount)||amount<0) throw Error('Enter valid, nonnegative amounts.');
    if(value<=0 || oneYear<=0 || tenYear<=0 || margin>10 || oneYear>20 || tenYear>20) throw Error('Inputs are outside the supported estimate range.');
    if(!['standard','h4p'].includes(mode)) throw Error('Unsupported calculator mode.');
    if(mode==='h4p' && (repairs>0 || repairFee>0)) throw Error('Purchase repair set-asides are not supported. Required repairs must be resolved before closing.');
    if((repairs===0 && repairFee!==0)||repairFee>Math.max(50,repairs*.015)) throw Error('Repair administration fee exceeds the permitted estimate bound or has no associated repairs.');
    const initialRate=Number((oneYear+margin).toFixed(3));
    const expectedRate=Number((tenYear+margin).toFixed(3));
    const lookup=lookupPlf(age,expectedRate);
    const fhaLimit=resolveFhaHecmCap(caseAssignmentDate,estimateDate);
    const maxClaimAmount=Math.round(Math.min(value,fhaLimit.cap));
    const principalLimit=Math.round(maxClaimAmount*lookup.factor);
    const ufmip=Math.round(maxClaimAmount*.02);
    const originationFee=Math.round(Math.min(6000,Math.max(2500,Math.min(maxClaimAmount,200000)*.02+Math.max(0,maxClaimAmount-200000)*.01)));
    const repairReserve=Math.round(repairs*1.5);
    const closingCosts=Math.round(ufmip+originationFee+fees+repairFee);
    const mandatoryObligations=Math.round(payoff+closingCosts+repairReserve);
    return {initialRate,expectedRate,...lookup,fhaLimit,maxClaimAmount,principalLimit,ufmip,originationFee,repairReserve,repairFee,closingCosts,mandatoryObligations,
      ...refinanceAvailability(principalLimit,mandatoryObligations),
      // Preserve the existing purchase formula in this scoped refinance correction.
      requiredInvestment:Math.round(Math.max(0,value-principalLimit+ufmip+originationFee))};
  }
  return {lookupPlf,refinanceAvailability,resolveFhaHecmCap,calculateEstimate,tableSource:table?.source,tableVersion:table?.version};
});
