# Replicates, pseudoreplication, SuperPlots, error bars
**Sources:** [E] Lazic 2010 BMC Neurosci [doi:10.1186/1471-2202-11-5](https://doi.org/10.1186/1471-2202-11-5) ; [E] Lord et al. 2020 JCB [doi:10.1083/jcb.202001064](https://doi.org/10.1083/jcb.202001064) ; [E] Cumming, Fidler & Vaux 2007 JCB [doi:10.1083/jcb.200611141](https://doi.org/10.1083/jcb.200611141) ;
[E] Jost & Waters 2019 JCB doi:10.1083/jcb.201812109 .
* Experimental unit = what the treatment is independently applied to (dish/animal), not the cell.
* Analysing cells as n inflates false positives because cells within a replicate are correlated (intra-class correlation).
* SuperPlot: cells as small points coloured by replicate; replicate means as large markers; test on replicate means.
* Error bars: SD describes spread; SEM and CI describe precision of the mean; always state which and n.

## Measured (examples/01, SYNTHETIC, seed 42, 2000 null experiments)
Cell-level Welch test (n = 600/group): **87.2 %** false positives. Replicate-level Welch on 3 means/group: **3.0 %** (nominal 5 %;
Welch is slightly conservative at n = 3). This is the quantitative reason the app tests replicate summaries by default.
