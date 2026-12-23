# Looped ConvNeXt

Project page for *ConvNets Beat Transformers in Parameter-Matched Looped Vision Models* by Chaohao Yang, Jin Hong Moon and Anand Bhattad, Johns Hopkins University.

The site is buildless HTML, CSS and JavaScript. GitHub Pages serves the repository root directly. Detailed analyses are kept in expandable sections so the main page is easier to skim.

## Local preview

```sh
python3 tools/serve.py --port 8777
```

Open <http://127.0.0.1:8777>. The preview server supports HTTP byte ranges, which are needed for reliable MP4 seeking in Safari/WebKit. No packages or build step are required.

## Content and assets

- `index.html` contains the article, scientific captions and tables. Team notes from the Markdown plan are not rendered.
- `static/css/index.css` provides responsive layouts, readable tables, figure viewers and disclosure styles. `static/css/personal-theme.css` retains the navy navigation and centered article layout, with 3Blue1Brown’s website font pairing: Source Serif 4 for body text and Figtree for headings and controls. Fonts are served locally. Plot widths are capped separately from image comparisons, with full-size viewing available on click.
- Article sections use a plain background and 48px separation. Text fills the section width, and captions fill their figure or section width; figures keep their independent size limits. Navigation groups the page into Overview, Results, Analysis and Resources; detailed analyses open from plain disclosure rows.
- `static/js/index.js` enhances figure tabs, comparisons, GIF/video controls and citation copying. Native video controls and figure links remain available without JavaScript.
- `static/paper.pdf` contains the paper and supplement.
- `static/images/research/manifest.json` records the source, dimensions and processing of paper-figure derivatives. The original research plots and image content are preserved; selected comparison points are annotated and mobile crops keep their labels.
- `static/images/samples.png` is the original paired sample figure. The gallery crop coordinates depend on its dimensions.
- The generation section embeds the two high-resolution Looped SiT / Looped ConvNeXt GIFs (`denoise_x0_sit_vs_conv_a.gif` and `_b.gif`) in place of the earlier animation. They sit side by side on desktop and stack on screens up to 768px wide. Each has independent stop/play controls and a final-frame still for reduced motion. Final samples are available in a disclosure. The early-exit video keeps manual playback and a shortcut to 1.9 seconds, where the displayed noise level is `t = 0.61`.
- The main correspondence figure is visible directly; the pass-by-pass comparison is omitted. Intuition includes the current animation and an optional interactive explorer. Earlier walkthroughs and the Discussion section are omitted.
- Classification, DINO and early-exit plots use SVG previews with larger labels at the same displayed sizes. Their original vector curves are retained, with reproducible generators and provenance in `tools/` and `static/images/research/`. Enlarging a figure opens its original full-size asset. Mobile generation curves also have a readable HTML legend.

## Verification

Run JavaScript syntax and whitespace checks with:

```sh
node --check static/js/index.js
git diff --check
```

For content changes, also check local asset/fragment references, mobile table scrolling, keyboard navigation in tabs/dialogs, video playback/seeking and reduced-motion behavior. Figure dimensions are declared to reserve space while lazy-loaded images decode.
