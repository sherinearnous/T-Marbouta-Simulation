export const fitCriteria={
  square_error:{label:'Square error',direction:'lowest',score:f=>f.square_error},
  ks_statistic:{label:'Kolmogorov–Smirnov D',direction:'lowest',score:f=>f.ks.statistic},
  ks_p:{label:'Kolmogorov–Smirnov p-value',direction:'highest',score:f=>f.ks.p},
  chi_statistic:{label:'Chi-square statistic',direction:'lowest',score:f=>f.chi.statistic},
  chi_p:{label:'Chi-square p-value',direction:'highest',score:f=>f.chi.p},
  aic:{label:'AIC',direction:'lowest',score:f=>f.aic},
  bic:{label:'BIC',direction:'lowest',score:f=>f.bic},
};

export function rankFits(fits,key){
  const criterion=fitCriteria[key]||fitCriteria.square_error;
  const score=fit=>criterion.score(fit);
  const sortable=fit=>Number.isFinite(score(fit))
    ? score(fit)*(criterion.direction==='lowest'?1:-1) : Infinity;
  const ordered=fits.filter(fit=>!fit.family.startsWith('empirical')).sort((a,b)=>sortable(a)-sortable(b));
  const best=ordered.find(fit=>Number.isFinite(score(fit)));
  return {criterion,ordered,best};
}
