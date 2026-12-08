/* EKONIX · Fizibilite > Yatırımcı Hesabı: hesap motoru (güneş + depolama + şarj).
   Formüller şirket merkezinden gelen yatırım tahmini şablonundan alınmıştır; proje verisi içermez.
   Yüzdeler p içinde yüzde olarak durur (8 = %8). p.asExcel açıkken şablondaki dört formül hatası aynen uygulanır:
   1) şarj ekipmanı bakımı (6. yıldan) giderlere eklenmez, 2) güneş bakım gideri gelir gibi toplanır,
   3) güneş IRR yalnızca ilk 5 yıldan hesaplanır, 4) proje nakit akışında güneş KDV'si ikinci kez düşülür. */
(function () {
  const n = (v) => (Number.isFinite(+v) && v !== '' && v !== null ? +v : 0);
  const pc = (v) => n(v) / 100;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const part = (gross, rate) => (gross / (1 + rate)) * rate;   // KDV dahil tutardaki KDV

  function irr(cf) {
    if (!cf.some((c) => c < 0) || !cf.some((c) => c > 0)) return null;
    const npv = (r) => cf.reduce((a, c, t) => a + c / Math.pow(1 + r, t), 0);
    let lo = -0.99, hi = 5;
    if (npv(lo) * npv(hi) > 0) return null;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (npv(m) > 0) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  function payback(cf) {
    let cum = cf[0];
    if (cum >= 0) return null;
    for (let y = 1; y < cf.length; y++) {
      if (cum + cf[y] >= 0 && cf[y] > 0) return y - 1 + -cum / cf[y];
      cum += cf[y];
    }
    return null;
  }
  // Ödenecek KDV: yatırımdaki indirilecek KDV bitene kadar sıfır. (paid eksi değerlerdir)
  function vatSeries(out, inp, init) {
    let co = 0, ci = init, paid = 0;
    return out.map((o, i) => {
      co += o; ci += inp[i];
      const v = -ci > co ? 0 : -(co + ci) - paid;
      paid += v;
      return v;
    });
  }
  const zero = (T) => Array(T).fill(0);
  const empty = (T) => ({ on: false, capex: 0, rev: zero(T), costs: zero(T), dep: zero(T), outVat: zero(T), inVat: zero(T), initVat: 0, vat: zero(T), cit: zero(T), extra: zero(T), ncf: zero(T + 1), lines: {} });

  function finish(m, T, citOf) {
    m.vat = vatSeries(m.outVat, m.inVat, m.initVat);
    m.cit = m.rev.map((_, i) => citOf(i, m));
    m.ncf = [-m.capex, ...m.rev.map((r, i) => r + m.costs[i] + m.vat[i] + m.cit[i] - m.extra[i])];
    return m;
  }
  const capexParts = (c, t) => {
    const e = n(c.equip), w = n(c.cons), d = n(c.dev), o = n(c.other);
    return { e, w, d, o, total: e + w + d + o, initVat: -(part(e, pc(t.vEq)) + part(w, pc(t.vCo)) + part(d, pc(t.vDev)) + part(o, pc(t.vOth))),
      net: (k) => (e / (1 + pc(t.vEq))) * k + (w / (1 + pc(t.vCo))) * k + d / (1 + pc(t.vDev)) + o / (1 + pc(t.vOth)) };
  };
  const push = (lines, key, i, v, T) => { (lines[key] || (lines[key] = zero(T)))[i] = v; };

  function solar(p, T) {
    const c = p.pv, t = p.tax, k = capexParts(c, t), m = empty(T);
    if (!(n(c.kw) > 0)) return m;
    m.on = true; m.capex = k.total; m.initVat = k.initVat;
    const omS = [];
    for (let i = 0; i < T; i++) {
      const y = i + 1, last = y === T;
      let gen = (1 - pc(c.deg1) - pc(c.deg) * (y - 1)) * pc(c.eff) * (1 - pc(c.acLoss)) * n(c.kw) * n(c.hours);
      if (y === 13) gen *= 1 - pc(c.invImpact);
      const self = gen * pc(c.selfRate) * n(c.salePrice), exp = gen * (1 - pc(c.selfRate)) * n(c.exportPrice);
      const dIn = last ? n(c.dispIn) : 0, dOut = last ? n(c.dispOut) : 0, inv = y === 13 ? n(c.invCost) : 0;
      m.rev[i] = self + exp + n(c.sub) + dIn;
      const om = m.rev[i] * pc(c.omRate) * (p.asExcel ? 1 : -1);
      omS[i] = om;
      m.costs[i] = om - n(c.insurance) - inv - n(c.lease) - dOut - n(c.otherCost);
      m.dep[i] = y <= 5 ? -k.net(1) / 5 : 0;
      m.outVat[i] = part(self + exp, pc(t.vPv)) + part(dIn, pc(t.vEq));
      m.inVat[i] = part(om - n(c.insurance) - dOut, pc(t.vSvc)) + part(-inv, pc(t.vEq));
      push(m.lines, 'pvKwh', i, gen, T);
    }
    return finish(m, T, (i) => -((m.rev[i] + omS[i]) / (1 + pc(t.vPv)) + m.dep[i]) * pc(t.cit));
  }

  function storage(p, T) {
    const c = p.st, t = p.tax, k = capexParts(c, t), m = empty(T);
    if (!(n(c.kwh) > 0)) return m;
    m.on = true; m.capex = k.total; m.initVat = k.initVat;
    const d1 = pc(c.deg1), d = pc(c.deg);
    for (let i = 0; i < T; i++) {
      const y = i + 1, last = y === T;
      const soh = Math.max(0, y === 1 ? (1 + (1 - d1)) / 2 : (1 - d1 - d * (y - 2) + (1 - d1 - d * (y - 1))) / 2);
      const base = n(c.kwh) * n(c.cycles) * pc(c.dod) * soh;
      const charge = base * pc(c.chEff), dis = base * pc(c.disEff);
      const sale = dis * n(c.sell), dIn = last ? n(c.dispIn) : 0, dOut = last ? n(c.dispOut) : 0;
      const cell = !p.asExcel && y === n(c.cellYear) ? n(c.cellCost) : 0;
      const buy = -charge * n(c.buy), fixed = -n(c.om) - n(c.insurance) - dOut;
      m.rev[i] = sale + n(c.sub) + dIn;
      m.costs[i] = buy + fixed - n(c.lease) - n(c.otherCost) - cell;
      m.dep[i] = y <= 10 ? -k.net(0.95) / 10 : 0;
      m.outVat[i] = part(sale, pc(t.vSvc)) + part(dIn, pc(t.vEq));
      m.inVat[i] = part(buy + fixed, pc(t.vSvc)) + part(-cell, pc(t.vEq));
      push(m.lines, 'stKwh', i, dis, T);
    }
    return finish(m, T, (i, s) => Math.min(0, -(s.rev[i] + s.costs[i] + s.dep[i] + s.vat[i]) * pc(t.cit)));
  }

  function charging(p, T) {
    const c = p.ev, t = p.tax, k = capexParts(c, t), m = empty(T);
    if (!(n(c.ac) + n(c.dc) > 0)) return m;
    m.on = true; m.capex = k.total; m.initVat = k.initVat;
    let kwh = 365 * 24 * (n(c.ac) * pc(c.uAc) + n(c.dc) * pc(c.uDc)) * (1 - pc(c.loss));
    const g = c.growth || [];
    for (let i = 0; i < T; i++) {
      const y = i + 1, last = y === T;
      if (y > 1) kwh *= 1 + pc(g[Math.min(y - 2, g.length - 1)]);
      const fee = y >= (n(c.feeFrom) || 3) && n(c.fee2) > 0 ? n(c.fee2) : n(c.fee1);
      const svc = kwh * fee, el = kwh * n(c.elec);
      const dIn = last ? n(c.dispIn) : 0, dOut = last ? n(c.dispOut) : 0;
      const rev = svc + el + n(c.sub) + dIn;
      const own = -svc * pc(c.share), plat = -(svc + el) * pc(c.opRate), ins = -pc(c.insRate) * (k.e + k.w), om = y >= 6 ? -rev * pc(c.omLate) : 0;
      const power = -(el + (kwh / (1 - pc(c.loss))) * pc(c.loss) * n(c.elec));
      m.rev[i] = rev;
      m.costs[i] = own + plat + ins - n(c.lease) - dOut + power + (p.asExcel ? 0 : om);
      m.dep[i] = y <= 5 ? -k.net(0.95) / 5 : 0;
      m.extra[i] = !p.asExcel && y === 6 ? n(c.add6) : 0;
      m.outVat[i] = part(svc + el, pc(t.vSvc)) + part(dIn, pc(t.vEq));
      m.inVat[i] = part(own, pc(t.vSvc)) + part(plat + ins - dOut, pc(t.vSvc)) + part(om + power, pc(t.vEq));
      [['kwh', kwh], ['svc', svc], ['el', el], ['own', own], ['plat', plat], ['ins', ins], ['lease', -n(c.lease)], ['om', p.asExcel ? 0 : om], ['power', power]].forEach(([key, v]) => push(m.lines, key, i, v, T));
    }
    return finish(m, T, (i, s) => -(s.rev[i] / (1 + pc(t.vSvc)) + s.costs[i] / (1 + pc(t.vSvc)) + s.dep[i]) * pc(t.cit));
  }

  function run(p) {
    const T = Math.min(25, Math.max(1, Math.round(n(p.term) || 10)));
    const pv = solar(p, T), st = storage(p, T), ev = charging(p, T), mods = [pv, st, ev];
    const add = (key) => zero(T).map((_, i) => sum(mods.map((m) => m[key][i])));
    const all = { capex: sum(mods.map((m) => m.capex)), rev: add('rev'), costs: add('costs'), dep: add('dep'), outVat: add('outVat'), inVat: add('inVat'), cit: add('cit'), extra: add('extra'), initVat: sum(mods.map((m) => m.initVat)) };
    all.vat = vatSeries(all.outVat, all.inVat, all.initVat);
    all.ncf = [-all.capex, ...all.rev.map((r, i) => r + all.costs[i] + all.vat[i] + all.cit[i] - all.extra[i] - (p.asExcel ? pv.vat[i] : 0))];
    let cum = 0;
    all.cum = all.ncf.map((v) => (cum += v));

    const f = p.fin, loan = all.capex * pc(f.ltv), N = Math.round(n(f.tenor)), r = pc(f.rate);
    let lev = null;
    if (loan > 0 && N > 0) {
      const pay = r > 0 ? (loan * r) / (1 - Math.pow(1 + r, -N)) : loan / N;
      let bal = loan;
      lev = { loan, interest: zero(T), principal: zero(T), shield: zero(T), cf: [-all.capex + loan] };
      for (let i = 0; i < T; i++) {
        if (i < N) { const it = bal * r, pr = pay - it; bal -= pr; lev.interest[i] = -it; lev.principal[i] = -pr; lev.shield[i] = it * pc(p.tax.cit); }
        lev.cf.push(all.ncf[i + 1] + lev.interest[i] + lev.principal[i] + lev.shield[i]);
      }
      lev.irr = irr(lev.cf);
    }
    return {
      T, pv, st, ev, all, lev,
      irr: irr(all.ncf), payback: payback(all.ncf),
      irrPv: pv.on ? irr(p.asExcel ? pv.ncf.slice(0, 6) : pv.ncf) : null,
      irrSt: st.on ? irr(st.ncf) : null,
      irrEv: ev.on ? irr(ev.ncf) : null,
    };
  }

  /* Duyarlılık (şablondaki yöntem): şarj tarafı (1+fiyat)(1+talep)/(1+TL değer kaybı) ile, güneş ve depolama yalnızca kurla
     ölçeklenir; fark kurumlar vergisi oranıyla vergi sonrasına çevrilir. Tam bir TL modeli değildir. */
  function stress(r, p, price, fx, traffic) {
    const cf = r.all.ncf.map((v, t) => {
      if (!t) return v;
      const i = t - 1, charge = r.ev.rev[i] + r.ev.costs[i], other = r.pv.rev[i] + r.pv.costs[i] + r.st.rev[i] + r.st.costs[i];
      return v + (charge * (((1 + price) * (1 + traffic)) / (1 + fx) - 1) + other * (1 / (1 + fx) - 1)) * (1 - pc(p.tax.cit));
    });
    return { irr: irr(cf), payback: payback(cf) };
  }

  globalThis.YATIRIM = { run, stress, irr, payback };   // tarayıcıda window.YATIRIM; testte import edilir
})();
