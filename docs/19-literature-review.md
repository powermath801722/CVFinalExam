# 19 — Literature review

**52 verified publications** (target ≥ 25).
All 52 entries below were **verified** against Crossref DOI metadata or publisher pages (see
[19b-citation-verification-log.md](19b-citation-verification-log.md) for status, corrections and notes). No DOI was
written from memory without resolving it. Items with details not seen in a source are flagged in the log.

Breakdown of the 52 entries: ids 1 to 51, where id 21 is split into 21a and 21b (the split was made when the library was created, commit 95d5a3f; no entry has been removed). 49 entries carry a DOI. Entries [5] (a book chapter with an ACM identifier), [41] (a USENIX open-access paper) and [47] (a textbook, ISBN) do not.

## Synthesis

1. **No universal segmenter (Meijering 2012; Caicedo 2019).** Classical thresholding + watershed (Otsu 1979; Vincent & Soille 1991; Malpica 1997) remain competitive on well-separated fluorescent nuclei but degrade with clustering, uneven illumination and modality change. Deep models (U-Net, StarDist, Cellpose) generalise better across modalities (DSB 2018), at the cost of models, runtimes and validation burden.
2. **Preprocessing matters but biases measurements** (Cromey 2010; Waters 2009). Illumination correction (BaSiC, CIDRE) improves both segmentation and intensity accuracy; CLAHE helps segmentation but invalidates intensity.
3. **Validation must match the task** (Maier-Hein 2024). Counting tasks need object-level metrics; pixel Dice hides merges. Human annotators disagree (Coelho 2009), so reference quality bounds measurable accuracy.
4. **Statistics must respect the experimental unit** (Lazic 2010; Lord 2020; Cumming 2007). Cell-level n inflates significance; replicate-level summaries and SuperPlots are the remedy.
5. **Reproducibility needs captured parameters and data** (Wilkinson 2016; Carpenter 2006). Pipelines-as-configuration (CellProfiler, Fiji macros) is the established pattern we follow.
6. **WebAssembly is fast but not native** (Haas 2017; Jangda 2019): plan for ~1.5× slowdown and single-thread execution.

## Evidence gaps relevant to this project

* Little peer-reviewed benchmarking of *browser* (Wasm) microscopy pipelines — we measure our own (performance report).
* Few studies quantify how JPEG compression affects nucleus morphometry — tested on synthetic data in the validation report.

## Annotated bibliography by theme

### Thresholding & classical segmentation

- **[1]** Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66. DOI: 10.1109/TSMC.1979.4310076 — <https://doi.org/10.1109/TSMC.1979.4310076>  
  *Relevance:* Introduces between-class-variance maximisation; still the default global threshold. Basis of our Otsu option.
- **[11]** Sauvola J, Pietikäinen M. Adaptive document image binarization. Pattern Recognition. 2000;33(2):225–236. DOI: 10.1016/S0031-3203(99)00055-2 — <https://doi.org/10.1016/S0031-3203(99)00055-2>  
  *Relevance:* Local mean+SD threshold; motivates adaptive thresholding beyond mean-C.
- **[2]** Vincent L, Soille P. Watersheds in digital spaces: an efficient algorithm based on immersion simulations. IEEE Trans Pattern Anal Mach Intell. 1991;13(6):583–598. DOI: 10.1109/34.87344 — <https://doi.org/10.1109/34.87344>  
  *Relevance:* Immersion-simulation watershed algorithm; foundation of cv.watershed-style flooding.
- **[3]** Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125. DOI: 10.1016/0165-1684(94)90060-4 — <https://doi.org/10.1016/0165-1684(94)90060-4>  
  *Relevance:* Formalises watershed via topographic distance; explains over-segmentation and marker control.
- **[4]** Malpica N, de Solórzano CO, Vaquero JJ, et al. Applying watershed algorithms to the segmentation of clustered nuclei. Cytometry. 1997;28(4):289–297. DOI: 10.1002/(SICI)1097-0320(19970801)28:4<289::AID-CYTO3>3.0.CO;2-7 — <https://doi.org/10.1002/(SICI)1097-0320(19970801)28:4%3C289::AID-CYTO3%3E3.0.CO;2-7>  
  *Relevance:* Applies marker-controlled watershed to clustered nuclei — the direct precedent for our dtWatershed pipeline.
- **[9]** Suzuki S, Abe K. Topological structural analysis of digitized binary images by border following. Comput Vis Graph Image Process. 1985;30(1):32–46. DOI: 10.1016/0734-189X(85)90016-7 — <https://doi.org/10.1016/0734-189X(85)90016-7>  
  *Relevance:* Border-following algorithm behind cv.findContours; defines contour hierarchy.
- **[10]** Borgefors G. Distance transformations in digital images. Comput Vis Graph Image Process. 1986;34(3):344–371. DOI: 10.1016/S0734-189X(86)80047-0 — <https://doi.org/10.1016/S0734-189X(86)80047-0>  
  *Relevance:* Chamfer distance transforms; background for cv.distanceTransform mask sizes.
- **[12]** Meijering E. Cell segmentation: 50 years down the road [Life Sciences]. IEEE Signal Process Mag. 2012;29(5):140–145. DOI: 10.1109/MSP.2012.2204190 — <https://doi.org/10.1109/MSP.2012.2204190>  
  *Relevance:* Review of 50 years of cell segmentation; argues no universal method exists.

### Enhancement, denoising & illumination

- **[5]** Zuiderveld K. Contrast limited adaptive histogram equalization. In: Graphics Gems IV. Academic Press; 1994.  — <https://dl.acm.org/doi/10.5555/180895.180940>  
  *Relevance:* CLAHE algorithm (clip limit, tiles, bilinear interpolation) used in preprocessing.
- **[6]** Pizer SM, Amburn EP, Austin JD, et al. Adaptive histogram equalization and its variations. Comput Vis Graph Image Process. 1987;39(3):355–368. DOI: 10.1016/S0734-189X(87)80186-X — <https://doi.org/10.1016/S0734-189X(87)80186-X>  
  *Relevance:* Adaptive histogram equalisation family; why clipping is needed.
- **[7]** Sternberg SR [initials not confirmed in a source; see docs/19b entry 7]. Biomedical image processing. Computer (IEEE). 1983;16(1):22–34. DOI: 10.1109/MC.1983.1654163 — <https://doi.org/10.1109/MC.1983.1654163>  
  *Relevance:* Rolling-ball background subtraction; we approximate with grey opening/top-hat.
- **[8]** Tomasi C, Manduchi R. Bilateral filtering for gray and color images. In: Sixth International Conference on Computer Vision (ICCV). 1998:839–846. DOI: 10.1109/ICCV.1998.710815 — <https://doi.org/10.1109/ICCV.1998.710815>  
  *Relevance:* Edge-preserving bilateral filter.
- **[34]** Peng T, Thorn K, Schroeder T, et al. A BaSiC tool for background and shading correction of optical microscopy images. Nat Commun. 2017;8:14836. DOI: 10.1038/ncomms14836 — <https://doi.org/10.1038/ncomms14836>  
  *Relevance:* BaSiC shading correction from image sets — better than single-image estimates; future work.
- **[35]** Smith K, Li Y, Piccinini F, et al. CIDRE: an illumination-correction method for optical microscopy. Nat Methods. 2015;12(5):404–406. DOI: 10.1038/nmeth.3323 — <https://doi.org/10.1038/nmeth.3323>  
  *Relevance:* CIDRE illumination correction; shows uncorrected shading biases measurements.

### Edge detection

- **[51]** Canny J. A computational approach to edge detection. IEEE Trans Pattern Anal Mach Intell. 1986;PAMI-8(6):679–698. DOI: 10.1109/TPAMI.1986.4767851 — <https://doi.org/10.1109/TPAMI.1986.4767851>  
  *Relevance:* Defines the edge criteria (detection, localisation, single response) and an approximate detector that marks maxima of the gradient magnitude of a Gaussian-smoothed image. Origin of `cv.Canny`, used in the Edge Lab (D22). Verified from the Crossref record and the IEEE Xplore abstract; the paper body was not read. Edges here are clues about brightness changes, not cell boundaries.

### Deep learning & benchmarks

- **[16]** Caicedo JC, Goodman A, Karhohs KW, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253. DOI: 10.1038/s41592-019-0612-7 — <https://doi.org/10.1038/s41592-019-0612-7>  
  *Relevance:* DSB 2018: 3,891 teams; deep learning generalises across modalities; defines the mAP-over-IoU-thresholds metric we implement.
- **[17]** Caicedo JC, Roth J, Goodman A, et al. Evaluation of deep learning strategies for nucleus segmentation in fluorescence images. Cytometry A. 2019;95(9):952–965. DOI: 10.1002/cyto.a.23863 — <https://doi.org/10.1002/cyto.a.23863>  
  *Relevance:* Compares DL vs. CellProfiler classical pipelines on BBBC039; DL reduces merge errors.
- **[18]** Stringer C, Wang T, Michaelos M, Pachitariu M. Cellpose: a generalist algorithm for cellular segmentation. Nat Methods. 2021;18(1):100–106. DOI: 10.1038/s41592-020-01018-x — <https://doi.org/10.1038/s41592-020-01018-x>  
  *Relevance:* Cellpose generalist flow-based segmentation; candidate for optional local ML.
- **[19]** Schmidt U, Weigert M, Broaddus C, Myers G. Cell detection with star-convex polygons. In: Medical Image Computing and Computer Assisted Intervention – MICCAI 2018. Springer; 2018:265–273. DOI: 10.1007/978-3-030-00934-2_30 — <https://doi.org/10.1007/978-3-030-00934-2_30>  
  *Relevance:* StarDist star-convex polygons for nuclei; compact model, candidate for ONNX export.
- **[20]** Ronneberger O, Fischer P, Brox T. U-Net: convolutional networks for biomedical image segmentation. In: MICCAI 2015. Springer; 2015:234–241. DOI: 10.1007/978-3-319-24574-4_28 — <https://doi.org/10.1007/978-3-319-24574-4_28>  
  *Relevance:* U-Net architecture underpinning most biomedical DL segmentation.
- **[49]** Hollandi R, Szkalisity A, Toth T, et al. nucleAIzer: a parameter-free deep learning framework for nucleus segmentation using image style transfer. Cell Syst. 2020;10(5):453–458.e6. DOI: 10.1016/j.cels.2020.04.003 — <https://doi.org/10.1016/j.cels.2020.04.003>  
  *Relevance:* nucleAIzer: style transfer for domain adaptation in nucleus segmentation.
- **[38]** Kumar N, Verma R, Sharma S, et al. A dataset and a technique for generalized nuclear segmentation for computational pathology. IEEE Trans Med Imaging. 2017;36(7):1550–1560. DOI: 10.1109/TMI.2017.2677499 — <https://doi.org/10.1109/TMI.2017.2677499>  
  *Relevance:* MoNuSeg H&E nuclei dataset; AJI metric; histology domain.
- **[21a]** Maška M, Ulman V, Svoboda D, et al. A benchmark for comparison of cell tracking algorithms. Bioinformatics. 2014;30(11):1609–1617. DOI: 10.1093/bioinformatics/btu080 — <https://doi.org/10.1093/bioinformatics/btu080>  
  *Relevance:* Cell Tracking Challenge benchmark design (segmentation & tracking measures).
- **[21b]** Maška M, Ulman V, Delgado-Rodriguez P, et al. The Cell Tracking Challenge: 10 years of objective benchmarking. Nat Methods. 2023;20(7):1010–1020. DOI: 10.1038/s41592-023-01879-y — <https://doi.org/10.1038/s41592-023-01879-y>  
  *Relevance:* Ten years of CTC results; segmentation quality as tracking bottleneck.
- **[45]** Ulman V, Maška M, Magnusson KEG, et al. An objective comparison of cell-tracking algorithms. Nat Methods. 2017;14(12):1141–1152. DOI: 10.1038/nmeth.4473 — <https://doi.org/10.1038/nmeth.4473>  
  *Relevance:* Objective comparison of tracking algorithms; informs time-lapse extension.

### Validation metrics & ground truth

- **[22]** Maier-Hein L, Reinke A, Godau P, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212. DOI: 10.1038/s41592-023-02151-z — <https://doi.org/10.1038/s41592-023-02151-z>  
  *Relevance:* Metrics Reloaded: choose metrics by problem fingerprint; pitfalls of Dice for small objects.
- **[23]** Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302. DOI: 10.2307/1932409 — <https://doi.org/10.2307/1932409>  
  *Relevance:* Origin of the Dice coefficient.
- **[50]** Jaccard P. The distribution of the flora in the alpine zone. New Phytol. 1912;11(2):37–50. DOI: 10.1111/j.1469-8137.1912.tb05611.x — <https://doi.org/10.1111/j.1469-8137.1912.tb05611.x>  
  *Relevance:* Origin of the Jaccard index (IoU).
- **[37]** Coelho LP, Shariff A, Murphy RF. Nuclear segmentation in microscope cell images: a hand-segmented dataset and comparison of algorithms. In: 2009 IEEE Int Symp Biomedical Imaging (ISBI). 2009:518–521. DOI: 10.1109/ISBI.2009.5193098 — <https://doi.org/10.1109/ISBI.2009.5193098>  
  *Relevance:* Hand-segmented nuclei dataset; quantifies human vs. algorithm variability.
- **[36]** Lehmussola A, Ruusuvuori P, Selinummi J, Huttunen H, Yli-Harja O. Computational framework for simulating fluorescence microscope images with cell populations. IEEE Trans Med Imaging. 2007;26(7):1010–1016. DOI: 10.1109/TMI.2007.896925 — <https://doi.org/10.1109/TMI.2007.896925>  
  *Relevance:* SIMCEP simulator — model for our synthetic ground-truth generator; generated BBBC005.
- **[15]** Ljosa V, Sokolnicki KL, Carpenter AE. Annotated high-throughput microscopy image sets for validation. Nat Methods. 2012;9(7):637. DOI: 10.1038/nmeth.2083 — <https://doi.org/10.1038/nmeth.2083>  
  *Relevance:* BBBC: annotated image sets for validation (our recommended real data).

### Quantitative microscopy, statistics & design

- **[24]** Lazic SE. The problem of pseudoreplication in neuroscientific studies: is it affecting your analysis? BMC Neurosci. 2010;11:5. DOI: 10.1186/1471-2202-11-5 — <https://doi.org/10.1186/1471-2202-11-5>  
  *Relevance:* Pseudoreplication — cells are not independent replicates.
- **[25]** Lord SJ, Velle KB, Mullins RD, Fritz-Laylin LK. SuperPlots: communicating reproducibility and variability in cell biology. J Cell Biol. 2020;219(6):e202001064. DOI: 10.1083/jcb.202001064 — <https://doi.org/10.1083/jcb.202001064>  
  *Relevance:* SuperPlots: show replicate-level variability; implemented in the Quantitative Lab.
- **[26]** Cumming G, Fidler F, Vaux DL. Error bars in experimental biology. J Cell Biol. 2007;177(1):7–11. DOI: 10.1083/jcb.200611141 — <https://doi.org/10.1083/jcb.200611141>  
  *Relevance:* Error bars: SD vs SEM vs CI; how to read them.
- **[27]** Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148. DOI: 10.1083/jcb.200903097 — <https://doi.org/10.1083/jcb.200903097>  
  *Relevance:* Accuracy/precision in quantitative fluorescence; acquisition pitfalls.
- **[28]** Jost AP-T, Waters JC. Designing a rigorous microscopy experiment: validating methods and avoiding bias. J Cell Biol. 2019;218(5):1452–1466. DOI: 10.1083/jcb.201812109 — <https://doi.org/10.1083/jcb.201812109>  
  *Relevance:* Rigorous microscopy experiment design, blinding, validation.
- **[29]** North AJ. Seeing is believing? A beginners' guide to practical pitfalls in image acquisition. J Cell Biol. 2006;172(1):9–18. DOI: 10.1083/jcb.200507103 — <https://doi.org/10.1083/jcb.200507103>  
  *Relevance:* Acquisition pitfalls (saturation, sampling) for beginners.

### Ethics, data & reproducibility

- **[30]** Cromey DW. Avoiding twisted pixels: ethical guidelines for the appropriate use and manipulation of scientific digital images. Sci Eng Ethics. 2010;16(4):639–667. DOI: 10.1007/s11948-010-9201-y — <https://doi.org/10.1007/s11948-010-9201-y>  
  *Relevance:* Ethical image-processing guidelines (12 rules).
- **[31]** Rossner M, Yamada KM. What's in a picture? The temptation of image manipulation. J Cell Biol. 2004;166(1):11–15. DOI: 10.1083/jcb.200406019 — <https://doi.org/10.1083/jcb.200406019>  
  *Relevance:* JCB policy on image manipulation.
- **[39]** Wilkinson MD, Dumontier M, Aalbersberg IJ, et al. The FAIR Guiding Principles for scientific data management and stewardship. Sci Data. 2016;3:160018. DOI: 10.1038/sdata.2016.18 — <https://doi.org/10.1038/sdata.2016.18>  
  *Relevance:* FAIR principles guiding our export package.
- **[43]** Williams E, Moore J, Li SW, et al. Image Data Resource: a bioimage data integration and publication platform. Nat Methods. 2017;14(8):775–781. DOI: 10.1038/nmeth.4326 — <https://doi.org/10.1038/nmeth.4326>  
  *Relevance:* IDR platform; data source with per-study licences.
- **[44]** Hartley M, Kleywegt GJ, Patwardhan A, et al. The BioImage Archive – building a home for life-sciences microscopy data. J Mol Biol. 2022;434(11):167505. DOI: 10.1016/j.jmb.2022.167505 — <https://doi.org/10.1016/j.jmb.2022.167505>  
  *Relevance:* BioImage Archive; long-term deposition target.
- **[46]** Linkert M, Rueden CT, Allan C, et al. Metadata matters: access to image data in the real world. J Cell Biol. 2010;189(5):777–782. DOI: 10.1083/jcb.201004104 — <https://doi.org/10.1083/jcb.201004104>  
  *Relevance:* Bio-Formats/metadata access; why proprietary formats need dedicated readers.

### Software platforms

- **[13]** Carpenter AE, Jones TR, Lamprecht MR, et al. CellProfiler: image analysis software for identifying and quantifying cell phenotypes. Genome Biol. 2006;7(10):R100. DOI: 10.1186/gb-2006-7-10-r100 — <https://doi.org/10.1186/gb-2006-7-10-r100>  
  *Relevance:* CellProfiler: modular pipelines, MeasureObjectSizeShape definitions we mirror.
- **[14]** Schindelin J, Arganda-Carreras I, Frise E, et al. Fiji: an open-source platform for biological-image analysis. Nat Methods. 2012;9(7):676–682. DOI: 10.1038/nmeth.2019 — <https://doi.org/10.1038/nmeth.2019>  
  *Relevance:* Fiji/ImageJ: reference platform for classical methods.
- **[48]** Bankhead P, Loughrey MB, Fernández JA, et al. QuPath: open source software for digital pathology image analysis. Sci Rep. 2017;7:16878. DOI: 10.1038/s41598-017-17204-5 — <https://doi.org/10.1038/s41598-017-17204-5>  
  *Relevance:* QuPath: open-source pathology analysis; interface ideas for annotation.

### Shape & focus measures

- **[42]** Hu MK. Visual pattern recognition by moment invariants. IRE Trans Inf Theory. 1962;8(2):179–187. DOI: 10.1109/TIT.1962.1057692 — <https://doi.org/10.1109/TIT.1962.1057692>  
  *Relevance:* Moment invariants; basis for moment-based shape features.
- **[32]** Pertuz S, Puig D, Garcia MA. Analysis of focus measure operators for shape-from-focus. Pattern Recognition. 2013;46(5):1415–1432. DOI: 10.1016/j.patcog.2012.11.011 — <https://doi.org/10.1016/j.patcog.2012.11.011>  
  *Relevance:* Compares 36 focus operators; no single best — motivates relative QC.
- **[33]** Pech-Pacheco JL, Cristóbal G, Chamorro-Martínez J, Fernández-Valdivia J. Diatom autofocusing in brightfield microscopy: a comparative study. In: Proc 15th Int Conf Pattern Recognition (ICPR-2000). 2000;3:314–317. DOI: 10.1109/ICPR.2000.903548 — <https://doi.org/10.1109/ICPR.2000.903548>  
  *Relevance:* Variance of Laplacian focus measure used in QC.

### WebAssembly

- **[40]** Haas A, Rossberg A, Schuff DL, et al. Bringing the web up to speed with WebAssembly. In: Proc 38th ACM SIGPLAN Conf Programming Language Design and Implementation (PLDI). 2017:185–200. DOI: 10.1145/3062341.3062363 — <https://doi.org/10.1145/3062341.3062363>  
  *Relevance:* Design of WebAssembly; safety and near-native goals.
- **[41]** Jangda A, Powers B, Berger ED, Guha A. Not so fast: analyzing the performance of WebAssembly vs. native code. In: 2019 USENIX Annual Technical Conference (USENIX ATC 19). USENIX Association; 2019:107–120.  — <https://www.usenix.org/conference/atc19/presentation/jangda>  
  *Relevance:* Measured Wasm slowdown vs native (~1.45–1.55× mean on SPEC).

### Textbook

- **[47]** Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4.  — <https://www.pearson.com/en-us/subject-catalog/p/Gonzalez-Digital-Image-Processing-4th-Edition/P200000003224>  
  *Relevance:* Standard reference for filtering, morphology, segmentation, descriptors.
