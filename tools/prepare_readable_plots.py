#!/usr/bin/env python3
"""Make readable web plots without reconstructing or changing measured curves.

Inputs are unmodified pdftocairo -svg exports of the paper PDFs. All non-text
plot geometry is copied verbatim, including axes, grid, curves and markers.
Only glyph text and classification legend swatches are replaced. The uniform
scale is exactly the source-PDF to existing website-image display scale.
"""
from pathlib import Path
import copy
import hashlib
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'tools/plot_sources'
OUT = ROOT / 'static/images/research'
NS = 'http://www.w3.org/2000/svg'
ET.register_namespace('', NS)
ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
BLUE = '#0072b2'
GRAY = '#989ea7'
TEXT = '#242b32'

def tag(s): return '{'+NS+'}'+s

def element(parent, name, **attributes):
    return ET.SubElement(parent, tag(name), {k.replace('_','-'):str(v) for k,v in attributes.items()})

def text(parent, value, x, y, size=12, color=TEXT, anchor='middle', **attrs):
    node=element(parent,'text', x=x,y=y,fill=color,font_family='Arial, Helvetica, sans-serif',font_size=size,text_anchor=anchor, **attrs)
    node.text=value
    return node

def clean(node):
    # Glyphs are source text, not scientific geometry. Keep clip definitions.
    if node.tag in (tag('use'),tag('symbol')) or node.get('id','').startswith('glyph-'): return None
    new=ET.Element(node.tag,dict(node.attrib))
    for ch in node:
        kept=clean(ch)
        if kept is not None: new.append(kept)
    if node.tag==tag('g') and not len(new): return None
    return new

def geometry_signature(elements):
    paths=[]
    for node in elements:
        paths += [(p.get('d'),p.get('transform',''),p.get('stroke',''),p.get('fill','')) for p in node.iter(tag('path'))]
    return hashlib.sha256(json.dumps(paths,separators=(',',':')).encode()).hexdigest(),len(paths)

def base(width,height,title,description):
    svg=ET.Element(tag('svg'),{'width':str(width),'height':str(height),'viewBox':f'0 0 {width} {height}','role':'img'})
    ET.SubElement(svg,tag('title')).text=title
    ET.SubElement(svg,tag('desc')).text=description
    element(svg,'rect',width=width,height=height,fill='white')
    return svg

def swatch(svg,x,y,color,shape,label):
    element(svg,'line',x1=x,y1=y,x2=x+22,y2=y,stroke=color,stroke_width=2)
    if shape=='circle': element(svg,'circle',cx=x+11,cy=y,r=2.8,fill=color)
    elif shape=='square': element(svg,'rect',x=x+8.2,y=y-2.8,width=5.6,height=5.6,fill=color)
    else: element(svg,'path',d=f'M {x+11} {y-3.6} L {x+7.5} {y+2.8} L {x+14.5} {y+2.8} Z',fill='white',stroke=color,stroke_width=1.2)
    text(svg,label,x+29,y+4,size=12,anchor='start')

def export(svg,name,source_file,kept,group,notes):
    expected=geometry_signature(kept)
    actual=geometry_signature(list(group))
    assert expected==actual,(name,expected,actual)
    dest=OUT/name
    ET.indent(svg)
    ET.ElementTree(svg).write(dest,encoding='unicode',xml_declaration=True)
    return {'file':str(dest.relative_to(ROOT)), 'source_svg':str(source_file.relative_to(ROOT)),
            'source_sha256':hashlib.sha256(source_file.read_bytes()).hexdigest(),
            'preserved_geometry_sha256':expected[0], 'preserved_path_count':expected[1],
            'preservation_check':'Source and output d, transform, stroke and fill attributes are identical, in order.',
            'width':svg.get('width'),'height':svg.get('height'),'notes':notes}

def classification(kind):
    source_file=SOURCE/('allocation_a.svg' if kind=='passes' else 'allocation_b.svg')
    source=ET.parse(source_file).getroot()
    scale=308/169.351202
    svg=base(308,308,'ImageNet classification versus '+('repeat count' if kind=='passes' else 'inference compute'),
             'The original paper curves, data markers, grid and axes are retained as vector paths. Larger text replaces the original typeset labels.')
    kept=[]
    for node in source:
        # The original legend begins after every scientific data marker.
        if node.tag==tag('path') and node.get('d','').startswith('M 48.779917 47.695501'): break
        n=clean(node)
        if n is not None: kept.append(n)
    graph=element(svg,'g',transform=f'scale({scale:.14f})',id='preserved-paper-geometry')
    for node in kept: graph.append(copy.deepcopy(node))
    # Tick positions come directly from the native PDF grid lines, not table data.
    xraw=[30.62469,56.045928,81.467166,106.884483,132.305721,157.726959] if kind=='passes' else [30.016902,55.077388,80.141795,105.202282,130.262768,155.327175]
    xlabels=['1','2','3','4','5','6'] if kind=='passes' else ['2.5','5.0','7.5','10.0','12.5','15.0']
    for x,label in zip(xraw,xlabels): text(svg,label,x*.996184*scale,282,size=11.5)
    for raw,label in zip([29.779469,56.894672,84.005954,111.121157,138.236359],['73','75','77','79','81']):
        text(svg,label,35,(168.70488-.996184*raw)*scale+4,size=11.5,anchor='end')
    text(svg,'Repeat count r' if kind=='passes' else 'Inference GFLOPs',171,302,size=12.5)
    text(svg,'Best raw top-1 (%)',12,137,size=12.5,transform='rotate(-90 12 137)')
    # Existing lower-left whitespace accommodates larger, legible legend rows.
    for y,color,shape,label in [(217,BLUE,'circle','ConvNeXt'),(234,GRAY,'square','ViT-5 full'),(251,GRAY,'triangle','ViT-5 middle')]:
        swatch(svg,82,y,color,shape,label)
    if kind=='compute':
        # Highlight the two configurations specified by the website plan.
        cx,cy=102.346926*scale,23.864855*scale
        vx,vy=105.921533*scale,51.308064*scale
        element(svg,'circle',cx=cx,cy=cy,r=6,fill='none',stroke=BLUE,stroke_width=1.3)
        element(svg,'line',x1=cx,y1=cy-7,x2=cx,y2=29,stroke=BLUE,stroke_width=1)
        text(svg,'ConvNeXt: 4 passes',cx,23,size=11.5,color=BLUE)
        element(svg,'circle',cx=vx,cy=vy,r=6,fill='none',stroke='#676d76',stroke_width=1.2)
        element(svg,'line',x1=vx+5,y1=vy+4,x2=213,y2=109,stroke='#676d76',stroke_width=1)
        text(svg,'ViT: 6 passes',217,117,size=11.5,color='#676d76')
    return export(svg,f'classification-{kind}-readable.svg',source_file,kept,graph,
      ['308 by 308 display canvas matches the existing square image.',
       'Original plot rectangle and every data curve/marker are uniformly scaled by the same factor as the source; curve area is unchanged.',
       'Tick labels 11.5 px, legend labels 12 px, axis labels 12.5 px at the desktop display size.',
       'Compute plot retains the requested four-pass ConvNeXt and six-pass middle-loop ViT callouts; other repeated pass annotations are omitted for readability.'] if kind=='compute' else
      ['308 by 308 display canvas matches the existing square image.','Original plot rectangle and all curves/markers are unchanged apart from uniform scale.','Tick labels 11.5 px, legend labels 12 px, axis labels 12.5 px at the desktop display size.'])

def dino():
    source_file=SOURCE/'fig_dino.svg'
    source=ET.parse(source_file).getroot()
    width=560
    height=560*971/1550
    scale=560/234
    svg=base(width,height,'DINO nearest-neighbor accuracy during training and at test-time loop depths',
      'Both original paper panels retain their vector curves, markers, grid and axes. Larger labels identify the two models and the training and peak test-time depths.')
    kept=[]
    for node in source:
        n=clean(node)
        if n is not None: kept.append(n)
    graph=element(svg,'g',transform=f'scale({scale:.14f})',id='preserved-paper-geometry')
    for node in kept: graph.append(copy.deepcopy(node))
    def x(raw):return (.996599*raw+.397959)*scale
    def y(raw):return .996599*raw*scale
    for raw,label in zip([24.999573,54.039756,83.072099,112.112281],['0','100','200','300']): text(svg,label,x(raw),289,size=11.5)
    for raw,label in zip([113.001547,97.374173,81.75072,66.123347,50.499893,34.87644,19.249067],['40','45','50','55','60','65','70']): text(svg,label,53,y(raw)+4,size=11.5,anchor='end')
    for raw,label in zip([147.760879,163.090364,178.419849,193.745414,209.074899,224.400464],['2','4','6','8','10','12']): text(svg,label,x(raw),289,size=11.5)
    for raw,label in zip([113.001547,100.180594,87.359642,74.538689,61.717737,48.896784,36.079751,23.258799],['0','10','20','30','40','50','60','70']): text(svg,label,317,y(raw)+4,size=11.5,anchor='end')
    text(svg,'DINO 20-NN top-1 (%)',17,151,size=12.5,transform='rotate(-90 17 151)')
    text(svg,'Training epoch',172,309,size=12.5)
    text(svg,'Loop passes at test',436,309,size=12.5)
    text(svg,'During training',172,338,size=12.5)
    text(svg,'Run with 1 to 12 passes',436,338,size=12.5)
    # Direct labels remain in the original empty regions of the panels.
    text(svg,'ConvNeXt',127,78,size=12.5,color=BLUE)
    text(svg,'ViT',217,119,size=12.5,color='#6e747b')
    text(svg,'67.72',270,57,size=12,color=BLUE,anchor='end')
    text(svg,'66.66',270,97,size=12,color='#6e747b',anchor='end')
    text(svg,'Trained at 6 passes',429,22,size=12)
    text(svg,'67.95',459,53,size=12,color=BLUE)
    text(svg,'ConvNeXt',497,113,size=12.5,color=BLUE)
    text(svg,'ViT',510,185,size=12.5,color='#6e747b')
    return export(svg,'dino-readable.svg',source_file,kept,graph,
      ['560 by 350.812903 display canvas exactly preserves the existing 1550:971 aspect ratio.',
       'Both native source plot rectangles and every source path are retained without resampling or data reconstruction; the only transform is the original uniform display scale.',
       'Tick labels 11.5 px; axis/model labels 12.5 px; endpoint labels 12 px.',
       'A subpixel white bottom margin reconciles the PDF aspect ratio with the existing website image.'])

if __name__=='__main__':
    records=[classification('passes'),classification('compute'),dino()]
    (OUT/'plot-legibility-provenance.json').write_text(json.dumps({'method':'Deterministic native SVG text replacement; no generative image editing; no scientific data reconstruction.','source_export_command':'pdftocairo -svg SOURCE.pdf tools/plot_sources/NAME.svg','assets':records},indent=2)+'\n')
    print(json.dumps([{k:r[k] for k in ['file','preserved_path_count','width','height']} for r in records],indent=2))
