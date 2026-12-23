# Readable early-exit figures

`../make-early-exit-readable.py` creates three SVGs in
`static/images/research/`. Run it from any directory with Python 3; it uses
only the standard library. It reads the two untouched Poppler exports in
this directory:

```sh
pdftocairo -svg figures/fig_elastic_full_22_1_388_3.pdf looped-convnext.github.io/tools/figure-sources/early-exit-native.svg
pdftocairo -svg figures/allocation_c.pdf looped-convnext.github.io/tools/figure-sources/classifier-exit-native.svg
python3 looped-convnext.github.io/tools/make-early-exit-readable.py
```

Run the export commands from the paper directory. The committed SVG source
snapshots allow reproduction without the paper PDFs or Poppler installed.

The script copies the original measurement paths and every attribute
verbatim, retaining curves, markers, line widths, dash patterns, grid,
axes, axis ranges and draw order. It changes only text layout and uses one
uniform layout transform per plot. FID panels retain a 541-by-541 plotting
square and their existing 674-by-852 / 666-by-852 aspect ratios. Their
three-row legend fits above the plot by reclaiming whitespace below it.
The classifier retains the original whole-figure scale and 706-by-739
aspect ratio, with the existing five-pass annotation.

FID legend type is at least 11px at 268px display width. The unguided
legend omits guidance weights, since its sampling is unguided. The guided
legend preserves weights 1.75 and 1.875. All SVGs use live Arial/Helvetica
text, with a generic sans-serif fallback and no font download dependency.

The generated `early-exit-readable-provenance.json` records source and
output SHA-256 hashes, copied path indices, measurement fingerprints and
the table cross-check. The script reloads each saved SVG and verifies all
copied path attributes against the source. It also checks all 32 FID
points against `supplementary.tex` lines 864–892, allowing only the
published table's two-decimal rounding and Poppler's coordinate rounding.
These table values validate the path selection; they are never used to
redraw measurements. No values are estimated from raster images, and no
potentially stale JSON data is used.

Original WebP assets remain unchanged as enlargement targets. Use a web
browser for final SVG inspection: ImageMagick's SVG renderer can omit
rotated text and misrender line/circle stroke widths.
