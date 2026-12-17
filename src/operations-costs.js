function cents(value) {
  const [whole,fraction=''] = String(value).split('.');
  return BigInt(whole)*100n + BigInt(fraction.padEnd(2,'0'));
}

function euros(value) {
  return String(value / 100n) + '.' + String(value % 100n).padStart(2,'0');
}

function periods(amount, cadence) {
  if (amount === null) return cadence === 'Único' ? { unico:null,mensual:0n,anual:0n } : { unico:0n,mensual:null,anual:null };
  const value = cents(amount);
  if (cadence === 'Mensual') return { unico:0n,mensual:value,anual:value*12n };
  if (cadence === 'Anual') return { unico:0n,mensual:(value+6n)/12n,anual:value };
  return { unico:value,mensual:0n,anual:0n };
}

function split(amount, groups) {
  if (amount === null) return groups.map(() => null);
  const seats = groups.reduce((sum,group)=>sum+BigInt(group.plazas),0n);
  const shares = groups.map(group=>{
    const weight = amount*BigInt(group.plazas);
    return { value:weight/seats,remainder:weight%seats };
  });
  const remaining = amount - shares.reduce((sum,share)=>sum+share.value,0n);
  const order = shares.map((share,index)=>({...share,index})).sort((a,b)=>
    a.remainder===b.remainder ? a.index-b.index : a.remainder>b.remainder ? -1 : 1);
  for (let i=0;i<Number(remaining);i++) shares[order[i].index].value++;
  return shares.map(share=>euros(share.value));
}

function licenseCosts(license) {
  const groups = new Map();
  for (const asset of license.equipos) {
    const key = asset.ubicacion_id;
    const group = groups.get(key) || {ubicacion_id:key,ubicacion:asset.ubicacion || 'Sin ubicación',plazas:0};
    group.plazas++;
    groups.set(key,group);
  }
  const distribution = [...groups.values()].sort((a,b)=>(a.ubicacion_id ?? Infinity)-(b.ubicacion_id ?? Infinity));
  if (!distribution.length) distribution.push({ ubicacion_id:null,ubicacion:'Sin asignar',plazas:0 });
  const costs = {};
  for (const kind of ['estimado','real']) {
    const amounts = periods(license['coste_'+kind],license.periodicidad);
    for (const [period,amount] of Object.entries(amounts)) {
      const field = kind+'_'+period;
      costs[field] = amount === null ? null : euros(amount);
      const shares = distribution[0].plazas === 0 ? [costs[field]] : split(amount,distribution);
      distribution.forEach((group,index)=>{group[field]=shares[index];});
    }
  }
  return { ...costs,distribucion:distribution };
}

function summarizeCosts(licenses) {
  const totals = {};
  for (const kind of ['estimado','real']) {
    for (const period of ['unico','mensual','anual']) {
      const key = kind+'_'+period;
      const applicable = licenses.filter(l=>period==='unico' ? l.periodicidad==='Único' : l.periodicidad!=='Único');
      const values = applicable.map(l=>l.costes[key]);
      const known = values.filter(value=>value!==null);
      totals[key] = { importe:known.length ? euros(known.reduce((sum,value)=>sum+cents(value),0n)) : null,
        desconocidos:values.length-known.length };
    }
  }
  return totals;
}
module.exports = { licenseCosts, summarizeCosts, cents, euros };
