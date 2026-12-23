#!/usr/bin/env python3
"""Relabel early-exit figures without redrawing their measurement paths.

The source SVGs are unmodified `pdftocairo -svg` exports of the paper PDFs.
Run from any directory with Python 3. Only the standard library is required.
"""
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tools/figure-sources"
OUTPUT = ROOT / "static/images/research"
NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", NS)
BLUE = "#0072b2"
DARK = "#333333"


def add(parent, tag, text=None, **attrs):
    node = ET.SubElement(parent, f"{{{NS}}}{tag}", {k.replace("_", "-"): str(v) for k, v in attrs.items()})
    if text is not None:
        node.text = text
    return node


def label(parent, x, y, text, size=28, anchor="start", **attrs):
    return add(parent, "text", text, x=x, y=y, font_size=size, text_anchor=anchor, **attrs)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def new_svg(width, height, title, description):
    root = ET.Element(f"{{{NS}}}svg", {"width": str(width), "height": str(height), "viewBox": f"0 0 {width} {height}", "role": "img", "aria-labelledby": "title description", "font-family": "Arial, Helvetica, sans-serif", "fill": "#222"})
    add(root, "title", title, id="title")
    add(root, "desc", description, id="description")
    add(root, "rect", x=0, y=0, width=width, height=height, fill="white")
    return root


def write_svg(root, name):
    ET.indent(root, space="  ")
    destination = OUTPUT / name
    ET.ElementTree(root).write(destination, encoding="utf-8", xml_declaration=True)
    return destination


def marker_legend(root, x, y, color, text, dashed=False):
    add(root, "line", x1=x, x2=x + 50, y1=y - 9, y2=y - 9, stroke=color, stroke_width=7, **({"stroke_dasharray": "12 7"} if dashed else {}))
    add(root, "circle", cx=x + 25, cy=y - 9, r=9, fill="white" if dashed else color, stroke=color, stroke_width=3)
    label(root, x + 64, y, text)


def native_paths(parent, paths, indices):
    copied = []
    for index in indices:
        node = deepcopy(paths[index])
        node.set("data-source-path", str(index))
        parent.append(node)
        # All original path attributes, including geometry, remain identical.
        assert {k: v for k, v in node.attrib.items() if k != "data-source-path"} == paths[index].attrib
        copied.append(index)
    return copied


def fid_panel(paths, guided):
    width = 674 if guided else 666
    source_x = 26 if guided else 177
    left, top, plot_size = (115 if guided else 111), 137, 541
    scale = plot_size / 122
    first = 132 if guided else 188
    description = "FID-10K on a logarithmic axis, using one to four middle passes. Blue solid curves use exit loss; gray dashed curves do not. Thin curves compare 450K updates. Thick curves compare the 800K baseline with 50K additional exit-loss updates. "
    description += "Guidance weights are 1.875 for the thin curves and 1.75 for the thick curves. " if guided else "All four curves use unguided sampling. "
    root = new_svg(width, 852, "With guidance" if guided else "Without guidance", description + "Curves and markers are copied unchanged from the paper PDF.")
    # Larger three-row legend, within whitespace reclaimed from the old footer.
    marker_legend(root, 88, 31, BLUE, "Exit loss")
    marker_legend(root, 332, 31, DARK, "No exit loss", dashed=True)
    add(root, "line", x1=53, x2=103, y1=61, y2=61, stroke="#111", stroke_width=7)
    label(root, 119, 70, "800K baseline / 850K exit" + (", w = 1.75" if guided else ""), 27.7)
    add(root, "line", x1=53, x2=103, y1=99, y2=99, stroke="#111", stroke_width=4)
    label(root, 119, 108, "450K" + (", w = 1.875" if guided else ""), 27.7)
    plot = add(root, "g", id="native-plot", transform=f"translate({left} {top}) scale({scale:.12f}) translate({-source_x} -36)")
    # Includes the native dashed grid, all 4 curves and 20 marker paths,
    # bounding box and tick strokes. No coordinates are estimated or redrawn.
    indices = list(range(123, 179)) if guided else list(range(179, 230))
    native_paths(plot, paths, indices)
    y_ticks = [(10, 138.464844), (20, 115.8125), (50, 85.871094), (100, 63.21875), (200, 40.566406)] if guided else [(20, 158), (30, 138.414062), (50, 113.742188), (100, 80.257812), (200, 46.777344)]
    for value, y in y_ticks:
        label(root, left - 20, top + (y - 36) * scale + 10, str(value), 29, "end")
    label(root, 0, 0, "FID-10K (log scale)", 29, "middle", transform=f"translate(34 {top + plot_size / 2}) rotate(-90)")
    xs = [39.082031, 71.125, 103.171875, 135.214844]
    for i, (x, flops) in enumerate(zip(xs, ["10.64", "13.19", "15.74", "18.28"]), 1):
        target_x = left + (x - 26) * scale
        label(root, target_x, 714, flops, 29, "middle")
        label(root, target_x, 749, f"{i} pass" if i == 1 else f"{i} passes", 27.7, "middle", fill="#555")
    label(root, width / 2 + 18, 791, "GFLOPs per denoiser evaluation", 28, "middle")
    label(root, width / 2, 838, "(a) With guidance" if guided else "(b) Without guidance", 31, "middle")
    name = "early-exit-guided-readable.svg" if guided else "early-exit-unguided-readable.svg"
    output = write_svg(root, name)
    # Cross-check the native line coordinates against the published TeX table.
    # This check validates the choice of paths; the table is never used to draw.
    values = ([[174.41, 134.46, 49.68, 6.97], [182.13, 150.69, 63.82, 6.18], [21.46, 8.34, 6.51, 6.19], [20.51, 8.94, 7.22, 6.98]] if guided else [[198.96, 176.34, 121.11, 27.63], [199.69, 180.70, 126.59, 23.80], [69.12, 39.43, 27.40, 24.07], [71.39, 43.32, 31.72, 28.09]])
    tick_a, tick_b = y_ticks[0], y_ticks[-1]
    slope = (tick_b[1] - tick_a[1]) / math.log(tick_b[0] / tick_a[0])
    max_error = 0
    for index, row in zip([first, first + 5, first + 10, first + 15], values):
        numbers = list(map(float, re.findall(r"-?\d+(?:\.\d+)?", paths[index].get("d"))))
        assert len(numbers) == 8
        for (_, y), value in zip(zip(numbers[0::2], numbers[1::2]), row):
            expected_y = tick_a[1] + slope * math.log(value / tick_a[0])
            max_error = max(max_error, abs(expected_y - y))
            # The published table rounds FID to 0.01, and pdftocairo rounds
            # coordinates to 1/256 point; allow those two quantizations only.
            assert abs(expected_y - y) <= abs(slope) * 0.005 / (value - 0.005) + 0.004
    return {"output": str(output.relative_to(ROOT)), "sha256": sha(output), "source_paths": indices, "measurement_paths": list(range(first, first + 24)), "preserved_attributes": "all, including d and transform", "native_plot_size": "541 x 541 SVG units (unchanged from existing crop)", "text_px_at_268px_width": round(27.7 * 268 / width, 2), "max_tex_table_check_error_pdf_units": max_error}


def classifier_panel():
    source = SOURCE / "classifier-exit-native.svg"
    paths = ET.parse(source).getroot().findall(f".//{{{NS}}}path")
    assert len(paths) == 105
    root = new_svg(706, 739, "Classifier early exit", "Final-checkpoint raw ImageNet top-1 accuracy as stage-3 repeats vary from one to twelve. The checkpoint was trained with six repeats. The five-pass point is circled; the six-pass point retains the original star and 76.31 label. All curve, marker and grid paths are copied unchanged from allocation_c.pdf.")
    scale = 706 / 169.351202
    plot = add(root, "g", id="native-plot", transform=f"scale({scale:.12f})")
    indices = list(range(75, 103)) + [104]
    native_paths(plot, paths, indices)
    x_at = lambda value: value * 0.996184 * scale
    y_at = lambda value: (176.689614 - value * 0.996184) * scale
    for value, y in zip([20, 40, 60, 80], [41.97873, 79.940014, 117.901298, 155.862582]):
        label(root, 77, y_at(y) + 10, str(value), 28, "end")
    for value, x in zip([1, 3, 5, 6, 8, 10, 12], [29.471853, 52.999144, 76.530356, 88.294002, 111.821293, 135.352505, 158.879796]):
        label(root, x_at(x), 678, str(value), 28, "middle")
    label(root, 0, 0, "Final-checkpoint raw top-1 (%)", 28, "middle", transform="translate(30 351) rotate(-90)")
    label(root, 391, 726, "(c) Stage-3 repeats at inference", 30, "middle")
    label(root, x_at(88.294002), 33, "trained (T = 6)", 28, "middle")
    # Preserve the source's six-pass annotation and the website's five-pass
    # callout. These annotations never alter a data path or point location.
    star_x = x_at(88.294002)
    add(root, "rect", x=star_x - 43, y=68, width=86, height=31, rx=2, fill="white")
    label(root, star_x, 92, "76.31", 27, "middle")
    five_x, five_y = 76.236689 * scale, 28.472129 * scale
    add(root, "circle", cx=five_x, cy=five_y, r=17, fill="none", stroke=BLUE, stroke_width=2.5)
    add(root, "path", d=f"M {five_x} {five_y + 17} L {five_x} 161", fill="none", stroke=BLUE, stroke_width=2)
    add(root, "rect", x=five_x - 76, y=161, width=152, height=43, rx=7, fill="white", stroke="#c7d5df", stroke_width=1.5)
    label(root, five_x, 191, "5 passes", 28, "middle", fill=BLUE)
    output = write_svg(root, "classifier-exit-readable.svg")
    return {"output": str(output.relative_to(ROOT)), "sha256": sha(output), "source_pdf": "figures/allocation_c.pdf", "source_svg": str(source.relative_to(ROOT)), "source_svg_sha256": sha(source), "source_paths": indices, "measurement_paths": [87] + list(range(92, 103)) + [104], "preserved_attributes": "all, including d and transform", "native_plot_scale": scale, "text_px_at_300px_width": round(27 * 300 / 706, 2), "annotations": "Original six-pass star and 76.31 text; existing website five-pass ring and label."}


def main():
    source = SOURCE / "early-exit-native.svg"
    tree = ET.parse(source)
    paths = tree.getroot().findall(f".//{{{NS}}}path")
    assert len(paths) == 230
    results = [fid_panel(paths, True), fid_panel(paths, False), classifier_panel()]
    for result in results:
        source_path = ROOT / result.get("source_svg", str(source.relative_to(ROOT)))
        original = ET.parse(source_path).getroot().findall(f".//{{{NS}}}path")
        reloaded = ET.parse(ROOT / result["output"]).getroot()
        copied = [node for node in reloaded.findall(f".//{{{NS}}}path") if node.get("data-source-path") is not None]
        assert len(copied) == len(result["source_paths"])
        for node in copied:
            index = int(node.get("data-source-path"))
            assert {k: v for k, v in node.attrib.items() if k != "data-source-path"} == original[index].attrib
        fingerprint = json.dumps([original[index].attrib for index in result["measurement_paths"]], sort_keys=True).encode()
        result["unchanged_measurement_attributes_sha256"] = hashlib.sha256(fingerprint).hexdigest()
        result["measurement_path_count"] = len(result["measurement_paths"])
        source_pdf = ROOT.parent / result.get("source_pdf", "figures/fig_elastic_full_22_1_388_3.pdf")
        if source_pdf.exists():
            result["source_pdf_sha256"] = sha(source_pdf)
    provenance = {"source_pdf": "figures/fig_elastic_full_22_1_388_3.pdf", "source_svg": str(source.relative_to(ROOT)), "source_svg_sha256": sha(source), "export_command": "pdftocairo -svg figures/fig_elastic_full_22_1_388_3.pdf looped-convnext.github.io/tools/figure-sources/early-exit-native.svg", "table_cross_check": "supplementary.tex lines 864–892; all sixteen FID-10K measurements in each panel", "method": "Copy the PDF export's path elements and all original attributes verbatim into a uniformly scaled group. Preserve grid, axes, ranges, marker sizes, line weights, dash styles and draw order. Replace outlined text with larger live SVG text and reflow the legend. No JSON data or image digitization used.", "outputs": results}
    pdf = ROOT.parent / provenance["source_pdf"]
    if pdf.exists():
        provenance["source_pdf_sha256"] = sha(pdf)
    (SOURCE / "early-exit-readable-provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")
    print(json.dumps([{k: v for k, v in result.items() if k in ("output", "sha256")} for result in results], indent=2))


if __name__ == "__main__":
    main()
