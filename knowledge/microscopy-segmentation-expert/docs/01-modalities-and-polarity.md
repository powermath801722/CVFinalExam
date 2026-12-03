# Modalities, polarity and what thresholding assumes
**Sources:** [E] Waters JC 2009 JCB [doi:10.1083/jcb.200903097](https://doi.org/10.1083/jcb.200903097) ; [E] North AJ 2006 JCB [doi:10.1083/jcb.200507103](https://doi.org/10.1083/jcb.200507103) ; [D] MicroscopyU https://www.microscopyu.com/microscopy-basics ; repo docs/01.
* Fluorescence: bright-on-dark, intensity ∝ fluorophore amount (within linear range) → thresholding is physically meaningful.
* Brightfield (unstained): weak absorption; invert polarity; background correction usually mandatory.
* Phase contrast: halos — intensity is not a monotone function of "cell-ness" → thresholds produce rings; prefer adaptive + fill, or ML.
* Rule [R]: the pipeline records `polarity` and `modality`; the Method Advisor refuses to call a pipeline "suitable" for phase/DIC.
