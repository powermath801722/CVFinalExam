# Writing documentation for scientific software
**Sources:** [D] Google developer documentation style guide https://developers.google.com/style ;
[D] Microsoft Writing Style Guide https://learn.microsoft.com/en-us/style-guide/welcome/ ;
[E] Cromey 2010 doi:10.1007/s11948-010-9201-y ; [E] Jost & Waters 2019 doi:10.1083/jcb.201812109 ;
[E] Maier-Hein 2024 doi:10.1038/s41592-023-02151-z ; [E] Wilkinson 2016 doi:10.1038/sdata.2016.18 (all verified in docs/19) ; CLAUDE.md.

## Audience and plain language [D → R]
* Readers are biologists, students and reviewers, not the developers. Lead with what the user can do and what the result means;
  put implementation detail later or in docs/.
* Plain language (both style guides): second person, active voice, present tense, short sentences, one idea per sentence,
  define a term at first use ("Otsu threshold — an automatic cut-off chosen from the image histogram").
* Prefer concrete units and examples: "areas are in **pixels²** unless you enter a pixel size in µm" beats "units may vary".

## Status words — never blur them [R]
| Word | Means | Evidence needed |
|---|---|---|
| **Designed / planned** | Exists on paper only | Spec or doc link |
| **Implemented** | Code exists in the repo | File path |
| **Tested** | Automated tests pass | Test command + output (`node tests/run.mjs`) |
| **Validated (synthetic)** | Accuracy measured against exact synthetic masks | docs/validation-report.md, labelled synthetic |
| **Validated (real data)** | Accuracy measured on real annotated images | Dataset + licence + report |
| **Measured** | A number produced by running something here | Command, date, machine |
| **Reported in literature** | Someone else measured it | Citation from docs/19 |
A feature that is *implemented and tested* is **not** *validated*. Synthetic validation is **not** real-data validation.

## Limitations are content, not small print [E → R]
* Image-processing ethics (Cromey 2010) and rigorous-design guidance (Jost & Waters 2019) both require disclosing every
  processing step and its effect on measurements. In our docs, every page that shows numbers links to the limitations list
  (CLAUDE.md): 8-bit analysis; synthetic validation only in the bundle; pixel units unless calibrated; morphology ≠ biology;
  statistics exclude segmentation uncertainty; IndexedDB is evictable — export.
* Say what the tool **cannot** do as plainly as what it can: "This tool does not diagnose disease and is not validated for clinical use."
* Metrics need context (Maier-Hein 2024): name the metric, the matching rule and the reference data next to any accuracy figure.

## Consistency with the code [R]
* Parameter names, defaults and units in docs must match the code; quote them from the source (e.g. default pipeline from docs/21 §D).
* Every number in prose must be traceable to a report or command output; "fast" or "accurate" without a number is not allowed.
* FAIR-style reuse (Wilkinson 2016): document export formats and metadata fields so another lab can reuse an export package.
