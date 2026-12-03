# Vector projects

[Documentation](../README.md) · [File formats](README.md)

A native vector project stores editable artwork, document resources and any source
records needed for interchange. Start with the [`.fvector` specification](fvector.md)
for the root, scene and object fields, validation limits and a complete example.
Writers emit envelope version 1. Readers accept versions 1–9. Brushes, meshes and
other recipes have their own versions, listed with their records below.

For file exchange, see [SVG](#retained-svg-source), [PDF](#pdf-interchange-and-shared-graphics)
and [Illustrator](#retained-illustrator-source). For output choices and conversion
diagnostics, see [vector export](../features/vector-export-review.md).

## Portable resource collection

A collection ZIP contains `project.fvector`, available linked sources, admitted
font files, and `report.json`. The report lists collected files and
missing dependencies. See the [resource collection specification](resource-collection.md).

<a id="resolution-and-strokes-optional-version-1-fields"></a>

## Resolution and strokes

`scene.dpi` is the resolution used for physical conversions (96 when absent; a finite, strictly positive value of at most 9,600). It never forces a raster allocation and is kept when a scene changes its objects.

Each object may carry `strokeCap` (`butt`, `round`, `square`), `strokeJoin` (`miter`, `round`, `bevel`), `strokePosition` (`center`, `inside`, `outside`) and `strokeDashes` (a list of non-negative lengths, in multiples of `strokeWidth`, subject to the general limit of 100,000 entries per collection). The defaults are `butt`, `miter`, `center` and an empty list respectively. A pattern made only of zeros renders as a solid stroke. Open ends render centred even when the object stores another alignment. Rendering bounds the extraction of extremely dense patterns without changing their serialization.

Shape parameters (radii, sides, points, arrows) use the common geometry codec. Text flow keeps an embedded Bézier path, its mode and options. An optional [source binding](#editable-text-path-sources) refreshes that snapshot from editable vector geometry. Gradients also keep their opacities, transition midpoints and smoothness.

<a id="guides-and-ruler-origin-optional-version-1-fields"></a>

## Guides and ruler origin

`scene.guides` uses Focale's `GuideCollection` codec: an `order` list of stable IDs and a `guides` list containing `id`, `orientation` (`horizontal` or `vertical`), finite `position`, and optional packed ARGB `color` (default `0xff00a8ff`). Absent or malformed entries are skipped by the shared tolerant reader; the native envelope retains its global size, nesting and finite-number validation. Existing order is normalized and valid unlisted IDs are appended. Empty collections are omitted.

`scene.perspectiveGrid` is optional and omitted when the document has no grid. It contains `kind` (`onePoint`, `twoPoint` or `threePoint`), finite document-space `horizon`, `origin` as `[x, y]`, positive `height`, `leftVanishingX`, `rightVanishingX`, `centerVanishingX`, `verticalVanishingY`, `frontWidth`, `depth` (0.05–0.95) and integer `divisions` (1–64). Every field is written for every kind so switching kinds keeps placed vanishing points. Readers drop a grid that is malformed or whose planes would be degenerate, such as a ground point above the horizon. SVG imports have no grid and SVG exports omit it.

The optional `scene.rulerOrigin` is a pair of finite document coordinates `[x, y]`
with default `[0, 0]`. It shifts the rulers and grid relative to the artwork.

Grid spacing/subdivisions, snapping flags and guide visibility/locking are application preferences, not project metadata. Exact anchor/segment selections and the rotation pivot are transient canvas state.

## Resource independence and clipboard

Placed vector `source` entries may retain an `identities` map from source-owned
IDs to their independent placement IDs (at most 200,000 nonempty, one-to-one
associations). It covers objects, paths, links, filters and nested source owners.
Duplication remaps the placement values. Source editing restores the current
children to their source IDs and intrinsic coordinates, retaining native metadata
and refusing to overwrite concurrent inline edits. Source saves keep surviving
placement IDs stable. Legacy entries without this optional map retain their current
child IDs; historical associations are not guessed from order or geometry.
See [placed vector identities](../adr/0441-placed-vector-identity-restoration.md).

Placed artwork owns its geometry and paints. Applying swatch, gradient or shape
presets embeds their values, so the receiving project can render them independently
of the original library.

The separate editable clipboard uses `focale-editable-clipboard`. Readers also accept
`atelier-vector-clipboard`. Its envelope carries a copy `token`, object trees and the
font, profile, symbol, colour and style resources they use. Writers select the
highest version required by the copied features. Readers accept versions 1–16
and enforce a 20,000,000-character limit. See the [clipboard codec](../../lib/features/clipboard/data/document_clipboard_codec.dart).

| Clipboard version | Feature requiring that version |
| --- | --- |
| 1–4 | Ordinary artwork (1), ordered paints (2), symbols (3), named colours (4) |
| 5–8 | Graphic styles (5), blends (6), repeats (7), geometry effects (8) |
| 9–12 | Gradient grids (9), text frames (10), named text styles (11), text path bindings (12) |
| 13–16 | Printing inks (13), text wrap (14), image tracing (15), freeform gradients (16) |

<a id="artboards-and-live-boolean-paths-optional-version-1-fields"></a>

## Artboards and live boolean paths

`artboard` on a root group stores its rectangle and background. Children use the
group's local coordinates and are clipped to that rectangle. Root artboards can
extend beyond the base canvas. Nested artboards are rejected.

On an editable path, `booleanComposition: true` applies the subpaths' `union`,
`subtract`, `intersect` and `exclude` operations in order. With the default
`false`, the subpaths use the path's fill rule. Expanding a live composition
writes ordinary closed contours with even-odd winding.

## Editable stroke outlines

Expanding a stroke writes ordinary filled Bézier contours. When the original fill
is retained, the object becomes a group containing the fill below the outlined
stroke. The group retains placement, opacity and masks. Editable text can
retain its text object alongside the generated stroke geometry. The saved
result needs no stroke-expansion recipe. See [contour outlines](../adr/0403-authored-contour-stroke-outlines.md)
and [text stroke expansion](../adr/0357-rendered-text-stroke-expansion.md).

<a id="shared-binary-resources-unpublished-version-1"></a>

## Shared binary resources

The optional `binaryResources` table shares binary payloads across the project. Keys are
lowercase SHA-256 hex digests; each value has exactly `byteLength` (decoded bytes)
and `bytes` (base64). Participating binary fields hold `{"resource": "<digest>"}`
instead of repeating base64. Readers also accept the former inline strings.

This applies to placed `source.bytes` and `source.editableDocument`,
`pdfOrigin.bytes`, `aiOrigin.bytes`, `embeddedFonts` entries, scene `iccProfile` and
`sourceProfiles` entries, and embedded pattern `rgba`, native `pixels` and
native `icc` fields. Internal printing-function schemas retain their independent
encoding and limits. Nested projects remain opaque source payloads until opened.

A table admits at most 4096 unique resources and 80 MiB of decoded bytes.
Placement metadata and source identities remain independent; equal bytes share
one immutable buffer after reopening. Inline legacy sources are interned during
that read, under the same aggregate resource budget. Binary fields copied by font, profile,
PDF and pattern models additionally have an 80 MiB logical expansion budget;
repeated immutable placed-source references do not duplicate that charge.
Every table payload is
checked against its declared length and digest; missing, malformed, oversized
and unreferenced entries fail before document adoption. References cannot access
external files or another project. Per-field limits still apply, including
32 MiB per placed source/archive, 16 MiB per font, the source-profile collection
budget and the existing pattern validation.

Clipboard and standalone preset writers emit inline base64. See
[resource ownership and loading](../architecture/vector-resources.md) and
[shared project resources](../adr/0435-shared-vector-project-resources.md).

<a id="creative-production-metadata-optional-version-1-fields"></a>
<a id="canvas-production-metadata-optional-version-1-fields"></a>
<a id="production-metadata-optional-version-1-fields"></a>

## Document metadata and canvas records

| Scene field | Persisted values |
| --- | --- |
| `variables`, `compositions` | Variable definitions, named data sets and active identity. Up to 256 named compositions capture per-object visibility, local translation or appearance. |
| `inspection` | Measurement scale and up to ten numbered sample positions and display formats. Sample coordinates are finite and bounded to ±1e9. Colours are sampled from the artwork. |
| `slices` | Ordered slices and web options. Up to 512 positive-size rectangles carry names, links, alt text and image or markup settings. A layer-driven slice retains fallback bounds. |
| `metadata` | Title, author, description, keywords, copyright, camera fields and retained EXIF, IPTC and XMP packets. |
| `counts` | Ordered, nonprinting count groups and markers with names, colours, visibility and marker/label sizes. A measurement bar is an ordinary group with `isMeasurementScaleMarker` set and calibration in `inspection.scale`. |

### Placed sources, styles and masks

An object's `source` records its identity, name, format, storage mode, dimensions,
raster flag and captured bytes. Linked sources can also record a path, modification
time and expected byte length. Decoding uses the captured data. SVG placements
retain child artwork. See [shared binary resources](#shared-binary-resources).

`style` uses the shared `LayerStyle` model for effects, fill opacity, channel
blending, Blend If, knockout and mask ordering. `blendMode` uses the native layer
enumeration and defaults to normal. `stylePatterns` embeds effect textures by
content ID, dimensions, straight RGBA and optional native samples.
A pattern paint owns its tile plus local `scale` (0.01–100), `angle` in radians
and `origin`.

An object's `mask` retains a closed path, fill rule and enabled state. The optional
`frame` flag identifies a frame mask on a group. Child placement is independent
of the frame path. See [mask settings](#common-editable-artwork).

<a id="frame-animation-and-editable-deformations-optional-version-1-fields"></a>

## Frame animation and editable deformations

Optional `scene.animation` uses Focale's `DocumentAnimation` codec: one to 1,000 uniquely identified frames, each with `id`, `name`, `durationMilliseconds` (0–655,350 milliseconds) and `layerVisibility` keyed by stable object identity. `loopCount` absent means a single pass; zero means infinite looping; a positive integer is the repeat count after the initial pass. Playback uses a 20 ms minimum delay for zero-duration frames; the project retains the authored duration. Missing animation metadata preserves still-document behavior.

Frames override authored visibility. Selected frames and playback time are session
state. Grid, pin and perspective deformations retain the input artwork and their
parameters in the [filter stack](#common-editable-artwork).

<a id="retained-svg-source-unreleased-version-1"></a>

## Retained SVG source

The optional top-level `svgSource` string stores the SvgKit-decoded original XML,
including metadata and unused definitions. SVGZ is decompressed and text encoding
is normalized before retention. The editable artwork lives in `scene`. The
128 MiB project limit includes the XML, which is validated on reopening.

An unchanged scene can export the original document. Changed scenes are encoded
from native values, retaining supported nonvisual annotations by object identity.
Ordinary `<use>` references expand to editable artwork on import. Eligible
targets marked with `data-focale-symbol-id` can restore a shared definition
and instances. See [document symbols](#document-symbols).

Gradients retain `userSpace`, `gradientTransform` and `focalRadius` for paint
placement and focal geometry.

<a id="pdf-interchange-and-shared-graphics-unreleased-version-1"></a>

## PDF interchange and shared graphics

For pixel editing, choose **File → Open PDF pages as images…**. Select pages
from their thumbnails or enter a range, then choose 72, 150 or 300 ppi.
The photo editor opens the selection in source order in one tab. Each page has
its own artboard and paintable pixel layer. Saving the result as a `.focale`
project preserves those pixels and the selected resolution. To share the edits
as one PDF, choose **File → Export → Export PDF**. Each artboard becomes a
page at the document resolution, with transparency printed on white. See
[ADR 0510](../adr/0510-pdf-pages-as-images.md).

Protected PDFs authenticate before their editable scenes are decoded. The retained
source is a decrypted rewrite, allowing deferred pages to reopen without saving
credentials. See [encrypted PDF import](../adr/0497-password-encrypted-pdf-import.md).

Optional top-level `pdfOrigin` owns the PDF `bytes`, imported baseline `pages`,
text-object-to-font-object `fonts`, and annotation-object-to-reference-pair
`annotations`. These are immutable source context; the editable `scene` remains
authoritative. The 128 MiB envelope budget includes this source and baseline; the original PDF payload remains limited to 20 MiB.
Top-level `embeddedFonts` maps stable content-hash family names to binary font
programs used by current text, including auxiliary artwork. This also retains
embedded text copied into a project with no PDF origin. Reopening registers and
checks those identities before presenting the document.

PDF artboards can keep a transparent background while the editor displays white
paper. An explicit artboard colour is preserved.

The first page is prepared on open. A pending artboard stores
`deferredPdf: {source, index}`. The source uses the binary-resource encoding
and admits up to 20 MiB. The zero-based page index is below 10,000.
Children already in the group are user additions. Preparing the page inserts its
original content below them and preserves the group's identity and transform.
Native save can retain the marker. SVG, PDF and raster output resolve pending
pages before conversion. See [progressive PDF pages](../adr/0455-pdf-fidelity-and-progressive-pages.md).

Optional object fields include `fillOpacity`/`strokeOpacity` (0–1, default 1),
`strokeMiterLimit` (at least 1, default 4), `strokeDashOffset` (stroke-width units,
default 0), `isolated` (default true), `softMask` (native artwork),
`luminanceMask` (default false), `textLayoutSource` and finite `textAdvances`.
Opacity masks also retain optional `maskInverted` (default false) and `maskClips`
(default true). Luminance artwork is composited over black when clipped and over
white otherwise; alpha masks ignore `maskClips`. Inversion complements the
complete resulting coverage before density and feather. Disabled masks retain
all their authored parameters. The shared compositor and mask capture apply the
same order. Current SVG/PDF preparation produces a bounded grayscale mask when
these non-default semantics require it, reports rasterization, and resets the
consumed flags on the derived mask. Vector-only export refuses that conversion.
Native project storage retains editable artwork and both flags unchanged.
The optional `maskLinked` flag defaults to true. When false, authored affine
placement edits compensate the local mask transform so its position in the
owner's parent space stays fixed, including while disabled. A singular object
placement is rejected for an unlinked mask. Reparenting and export coordinate
conversion retain the local object/mask relationship rather than compensating
an apparent edit. Linking is independent of linked-object selection groups.

Imported advances apply while the text and its metrics match the source.

`VectorPaint.tiling` stores `artwork`, `[left,top,right,bottom]` bounds, nonzero
`[x,y]` repeat steps and a six-number affine transform. Gradient paints also retain
`extendStart`/`extendEnd` (default true) and `constrainFocus` (default true).
`object.mesh` owns `points`, ARGB `colors` and triangle vertex `triangles`; it is
exclusive of path, procedural shape, text, source and child geometry. Mesh limits
are 65,535 vertices and 300,000 indices. `source.interpolate` defaults to true;
false selects nearest-neighbour raster sampling.

<a id="precise-paints-and-editable-transfers-optional-version-1-fields"></a>

## Precise paints and editable transfers

A solid `VectorPaint` may carry `exactColor`, using the shared `ProfiledColor`
codec (profile identity, native components, alpha and floating working RGB).
Packed ARGB remains its display fallback; an exact value whose fallback no longer
matches is ignored. Text uses the same precise character colour, including styled
ranges. Gradient stops already use the common precise colour and independent
opacity-stop model; reversing a gradient preserves those values and midpoints.

`scene` carries `colorMode` and `colorProfile`, with optional base64 `iccProfile`
for its working profile. `sourceProfiles` maps content-derived profile IDs to
ICC payloads referenced by imported or pasted paints. Built-in profiles
need no payload. Resource decoding validates profile identity, count and encoded
size before accepting the collection. Missing fields retain sRGB defaults.
CMYK/Gray/RGB and supported ICC paints retain their native components in PDF
output; gradient functions use bounded 257-sample, 16-bit tables. SVG exports
convert to sRGB. Native projects retain the authored colour values.

Portable clipboard data is shared with native layer copy/paste. Compatible
shapes, texts and groups become ordinary editable destination objects/layers.
Contents without an equivalent retain an incorporated editable source and a
preview. A vector `source` may therefore include `editableDocument`,
containing the complete native `.focale` archive; its usual `bytes` hold the
preview image. The per-source 32 MiB bound also applies to this archive.
These bytes are retained through copying, undo, project save and recovery.
Editing the source opens the normal nested-document editor; saving updates its
owning object only while that parent adoption and source are still current.

<a id="positioned-glyph-clusters-unreleased-version-1"></a>

### Positioned glyph clusters

`textGlyphs`, `textClusters` and `textCodes` are optional arrays paired with
`textAdvances`. `textGlyphs` contains display strings, including private-use font
aliases for imported ligatures. `textClusters` contains the corresponding
original Unicode strings, whose concatenation equals `textLayoutSource`.
`textCodes`, when present, contains lowercase hexadecimal PDF character codes
of one to four bytes. Source codes are used only with a matching retained font;
re-embedding preserves display glyphs and emits original Unicode mappings.

Embedded CID TrueType fonts can omit some or all ToUnicode entries. When the
source encoding and CID-to-glyph map identify an existing nonzero glyph, its
original display alias and advance remain intact; the unknown semantic cluster
is explicitly U+FFFD. No Unicode character is inferred from a glyph number.
This uses the existing version-one fields, including after native save and
detached copying. Missing or out-of-range glyphs remain rejected.

Each array is limited to 100,000 items, each string to 128 UTF-16 units. Glyph,
cluster and advance counts must agree; source codes are either absent or have
the same count. Legacy objects without these arrays keep per-Unicode-scalar
advances. Changing text/font metrics invalidates positioned drawing. Ordinary
Unicode remains in `text.text`, so search and editing do not expose aliases.

Clipping masks accept empty and degenerate closed contours. They represent an
empty visible region; disabling or editing the mask can reveal its children.

`replacementText` is an optional Unicode string (at most 100,000 UTF-16 units)
representing a whole artwork span. PDF ActualText uses it for color emojis or
other graphics assembled from several glyphs. It belongs to the containing
pass-through group, survives native transfers and is re-emitted around the
entire span. It is distinct from each child text object's Unicode mapping.

## Editable filter stacks and common output

Objects may retain a `filters` array of native `SmartFilter` records (at most
128, with distinct IDs). Each record retains its operation, enabled state,
opacity and blend mode. Operations include catalogue filters, Filter Gallery,
Shape Blur, Camera Raw, the shared `adjustment` operation and retained SVG graphs
(`svgGraph`, documented in [SVG filters](svg-filters.md)). Geometry, text and
group children remain authored content; derived filter images are not saved.

Optional `filterMask` contains an authored object subtree in the owner's local
coordinates. Its luminance multiplied by alpha blends the unfiltered input with
the filtered result. `filterMaskEnabled` defaults to true and
`filterMaskInverted` to false. An absent mask means full coverage. These fields
remain independent of the outer clipping and soft masks. Older version-1
projects without these fields keep their previous appearance.

For SVG, an eligible filter graph can be written as native filter markup.
Other pixel-filtered appearances can require a rendered image in SVG or PDF.
See the [SVG filter format](svg-filters.md) and [export choices](../features/vector-export-review.md).
<a id="legacy-pdf-graphics-and-baseline-sharing-unreleased-version-1"></a>

## Legacy PDF graphics and baseline sharing

Optional `knockout` (false), `fillOverprint` (false), `strokeOverprint` (false)
and `overprintMode` (0 or 1, default 0) retain PDF graphics state independently
of the RGB preview. Group properties expose knockout; paint properties expose
fill/stroke overprint and zero-ink retention. Export preserves process components
and overprint settings. RGB display does not simulate printing separations.
Knockout coverage currently supports normal-blend geometric children, including
clipping and opacity masks; unsupported intrinsic shapes remain explicit errors.
Even an entirely transparent child removes earlier group coverage in its shape.

`glyphProgram` stores a Type 3 glyph's byte `code`, encoding `name` and finite
horizontal `advance`. Its owner's children are editable graphics in font units;
the owner's transform positions them. Native transfer, save and PDF export retain
this identity independently of Unicode. A supplied ToUnicode mapping remains
`replacementText`; unknown Unicode is never guessed. Rewritten glyphs use Type 3
programs, including binary image stencils; identical programs share one font. Arbitrary color edits require `d0`,
which can change a PDF viewer's glyph-cache rasterization relative to source `d1`
programs even when every stencil pixel remains identical.

A baseline page or subtree in `pdfOrigin.pages` can be `{"sceneObject": "id"}`
when it equals an already serialized scene object. Decoding resolves this only
against the validated immutable scene; missing references, repeated baseline
identities and expanded trees above 50,000 objects fail. A pattern tile shared by
several fills may repeat its identities only when every occurrence is equal. Edited subtrees retain
their original baseline. Older self-contained baselines remain readable, and the
128 MiB project budget includes retained baselines. Direct RGB JPEG scans keep their compressed
codestream after dimension checks, avoiding unnecessary native PNG expansion.

Nonembedded Standard 14 faces use the host font resolver and become portable
embedded metric peers for detached native copies. Such fonts can differ visually
from another PDF viewer's substitute. Bounded Type 1 conversion retains curves
and advances without executing PostScript; Type 1 raster hints are not retained.
Name-keyed CFF retains glyph identity and embeds explicit encodings.

Uncalibrated DeviceCMYK uses the CC0 CGATS001Compat preview LUT from ChromaLib.
Its exact colours use the built-in `pdfDeviceCmyk` profile identifier. Only its
forward conversion is needed; it is never assigned as an editing, proofing or
print profile, and conversions into its inks use the `genericCmyk` black
generation. Original CMYK components remain authoritative for PDF export, which
writes them as DeviceCMYK.
The pinned source, license and deterministic normalization are recorded in
`assets/legal/pdf-device-cmyk.txt` and `tool/generators/prepare_pdf_cmyk_preview/prepare_pdf_cmyk_preview.py`.
PDF alpha constants are clamped to [0, 1]. Only duplicate `Group` keys are
admitted by the host; PdfCore stays strict unless explicitly configured.

<a id="common-editable-artwork-unreleased-version-1"></a>

## Common editable artwork

Paints optionally carry `content`, using the native `FillContent` codec, and
`resources`, using `EmbeddedPatterns`. This covers angular, reflected and diamond
ramps, dithering, reverse, exact gradient stops and native pattern tiles on fills
and strokes. Existing solid/linear/radial SVG paints remain readable. The common
paint controls and gradient handles retain these settings; native pattern bytes
travel through presets, clipboard, recorded operations and project JSON.

`adjustment` uses the native `LayerAdjustment` payload and identifies a backdrop
adjustment, without geometric/text/source content or children. It shares native
opacity, blend, group-isolation and mask rules. It operates on content below it,
whereas an adjustment in `filters` operates only on its owner's input. The common
backdrop planner serves both canvas compositors.

`maskEnabled` defaults to true; `maskSettings` and `filterMaskSettings` use native
`MaskSettings` (density and feather). Mask artwork remains local to its owner.
Painting opens a transient native mask workspace with brushes, pixel selections,
inversion and Select and Mask. Apply transfers coverage, coordinates and settings
in one parent undo step; Cancel leaves the parent unchanged. The workspace is not
an open document tab. Outstanding edits or a replaced parent invalidate Apply.
It stores a PNG coverage snapshot; native tool history belongs to the transient
session, while authored shapes/text/groups remain in the parent.

A filter with `operation.type = "deformation"` carries `recipe`: either a mesh
(`columns`, `rows`, backward normalized `offsets`) with optional `puppet` pins,
elasticity/density/expansion controls; or `planes`, each retaining source and target
corners. Mesh dimensions are 2–129 per axis and puppet drafts admit at most 1,024
pins. Existing plane validation applies. Parameters reopen in the original common
dialog. Evaluation uses native displacement/perspective kernels and source channel
precision. Optional `filterBounds` is a finite positive local `[x,y,width,height]`
sampling frame. A projective transform can expand it; when expanding an existing
stack, an editable child keeps the previous sampling frame. Affine transforms
remain exact geometry transforms. Mesh/pin dialogs use a fixed input extent;
content moved beyond it is clipped. Original paths, text, sources and paints are
never replaced by derived preview pixels.

## Object organization and export diagnostics

Objects persist `locked` as the shared `{transparency, pixels, position}` protection
record, `colorLabel` as a `LayerColorLabel` name and optional `linkGroupId` membership.
Fine locks apply through ancestry;
labels do not affect rendering. Clipboard duplication remaps link groups with object
identities, and linked movement retains each object's original parent space.

<a id="retained-variable-width-strokes-unreleased-version-1"></a>

## Retained variable-width strokes

An explicit single-contour object may include `widthProfile`, using the strict
`PathWidthProfileCodec` payload: `{"version":1,"nodes":[{"id":"point","position":0.5,"left":0.8,"right":0.2}]}`.
Positions are normalized local arc length. Left/right values multiply the nominal
`strokeWidth` before the object transform. Nodes have stable nonblank IDs, distinct
positions in `[0,1]` and finite nonnegative factors; at most 1,024 nodes are allowed.
An empty node list explicitly means uniform `.5/.5`. Absence means an ordinary
stroke; explicit null, unknown fields/versions and malformed values are rejected.

The original `path`, paints, cap, join and miter limit remain ordinary object fields.
Derived outlines/caches are never serialized. Loading evaluates the complete binding
and rejects incompatible or numerically unsupported geometry instead of discarding
width data. Closed contours require continuous left/right endpoint factors. The
initial binding admits centered, undashed explicit single contours without styles,
filters, sources, text or mesh geometry. See the maintained
[width support contract](../features/path-width-profiles.md).

Copy, undo, native save/reopen and recorded vector profile edits retain width nodes.
SVG/PDF export emits ordinary filled outlines in a separate derived scene; raster
and layered export use the common appearance projection. Neither interchange output
changes the native original. Removing variable widths and expanding a stroke are
explicit undoable edits. Pressure strokes use this same payload: the fitted spine
and derived editable nodes survive reopening; raw device samples are not stored.
Reverse, exact subdivision, close and opening a single closed contour preserve
the geometry/profile pair. Other topology operations still require expansion.

<a id="retained-vector-brushes-unreleased-versions-1-2-and-3"></a>
<a id="retained-vector-brushes-unreleased-versions-1-and-2"></a>

## Retained vector brushes

An explicit stroke may contain a `brush` instead of `widthProfile`. Version 1
retains open calligraphic/art brushes:

```json
{"version":1,"kind":"calligraphic","angle":45,"roundness":0.25,"profile":{"version":1,"nodes":[]}}
```

Version 1 `kind` is `calligraphic` or `art`. Both carry a finite angle in `[-180,180]`,
roundness in `[0.05,1]` and the strict width-profile payload above. Angle and
roundness affect the calligraphic nib; art follows the spine tangent. Profile
positions always refer to the original spine's normalized local arc length.
The original `path`, `strokeWidth`, paints and placement remain object fields.

Art also requires `fillRule` (`nonZero` or `evenOdd`) and `artwork`, an array of
closed contours. Each contour contains at least three anchors encoded as
`[x,y,inX,inY,outX,outY]`, with relative handle offsets. Missing handles are pairs
of nulls. Anchor positions and absolute controls fit normalized x `[0,1]` and y
`[-0.5,0.5]`, with a `1e-12` normalization rounding allowance. At most 256 source
anchors are accepted. Source names, identities, paints and transforms are not part
of this silhouette payload. Each definition owns immutable source collections.

Version 2 requires `kind: "pattern"`, the same angle/roundness/profile fields and
one `pattern` object. It has exactly these fields: `version: 1`, required `side`,
nullable `start`, `end`, `rightCorner`, `leftCorner`, `fit` (`stretch` or `space`),
finite `scale` in `[0.1,10]` and finite `spacing` in `[0,3]`. Each non-null tile
has exactly `artwork` (the same normalized contour encoding), `fillRule` and a
finite positive `aspectRatio`. All five slots own their source geometry. Natural
tile length equals nominal stroke width times scale times aspect ratio; spacing
is relative to the side tile's natural length. Angle/roundness remain inert for
patterns. Version 2 does not accept top-level `artwork`/`fillRule`; version 1 does
not accept `pattern`.

Pattern spines may be open or closed; closed pressure endpoint factors must
agree. Endpoint sources are retained but ignored on closed spines. Corner slots
refer to the turn direction in local screen coordinates. Fitting, reserved corner
bounds and rigid ornament pressure semantics follow the maintained brush contract.
Named presets are local preferences containing complete definitions; native
objects never store a mutable preset reference.

Unknown fields, kinds or versions, null payloads, malformed coordinates, excessive
collections and dual `brush`/`widthProfile` ownership are rejected. Native loading
validates the complete geometry binding, including family-specific spine/stroke admission and aggregate tile work limits.
Cached outlines are never persisted. SVG/PDF receive ordinary painted contours
from the same derived geometry as display. See [Vector brushes](../features/vector-brushes.md)
for the supported authoring and numerical contract.

Version 3 also supports `scatter`, original-colour tiles and art tiles whose
natural aspect ratio differs from one. It retains angle, roundness and profile,
adds required boolean `originalColors`, and carries exactly the matching payload:
`artTile`, `pattern` or `scatter`. Art version 3 does not contain the legacy
`artwork`/`fillRule` fields. Definitions use the smallest supported version.

A coloured tile contains exactly `version: 2`, `aspectRatio` and `layers`. Each
of its 1–16 layers contains `artwork`, `fillRule`, nontransparent unsigned ARGB
`color` and optional matching `exactColor` with portable process components. Coordinates use the same normalized space as monochrome tiles;
all source layers together admit 256 anchors. Boolean union produces hit coverage;
ordered layer geometry produces paint. Derived coverage and colours are not saved.

The `scatter` record contains `version: 1`, `tile`, `scale` (0.1–10), `spacing`
(0.1–20), `sizeJitter` (0–0.95), `scatter` (0–10), `angle` (-180–180),
`angleJitter` (0–180), boolean `followPath`, and integer `seed` (0–2147483647).
Scale and spacing use natural motif dimensions; perpendicular variation uses
stroke width. Three xorshift32 draws per station control size, displacement and
angle. State starts at `(seed ^ 0x9e3779b9) & 0xffffffff`; each draw applies xor
left-13, unsigned-right-17, left-5 with a 32-bit mask after each step, then maps
to `state / 2147483648 - 1`. Colour paint passes are bounded to 2048 and 65536
anchors in addition to the shared coverage budgets. Native files retain the seed,
never a platform-specific generator state.

<a id="retained-live-paint-unreleased-versions-1-and-2"></a>

## Retained Live Paint

An ordinary group may contain `livePaint` beside its editable `children`:

```json
{"version":1,"gapDistance":0,"edgeColor":4278190080,"edgeWidth":1,"marks":[{"source":"boundary-id","x":30,"y":40,"edge":false,"color":4294901760,"width":1}]}
```

Children are independent editable path/shape sources. Their transforms remain local
to the group. Source appearance is retained but inactive; initial fills are empty
and unpainted authored edges use `edgeColor` and `edgeWidth`, with round caps/joins.
Virtual gap bridges have no stroke. Gap distance and stroke widths use group pixels.

Each chronological mark holds a source object ID and a point in that source's
local frame. `edge: false` resolves into the containing face that still includes
that source; `edge: true` resolves to its closest boundary fragment. The last
resolving mark wins. Version-1 solid marks retain this single-seed behavior; a null
colour explicitly erases paint. Missing faces or sources leave dormant marks. Copying
remaps source IDs together with the group's children. Derived region IDs, edge IDs
and caches are never serialized. See the [editing contract](../features/live-paint.md).

The decoder accepts versions 1 and 2, finite coordinates with absolute values at most
`1e9`, widths in `(0, 1e6]`, gap distance in `[0, 1e6]`, nullable unsigned 32-bit
colours and at most 1,024 marks. Loading validates the full binding against the
bounded detector and its 4,000,000-operation matching budget. Invalid bindings
fail instead of silently losing paint. No released envelope version changes.

Version 2 writes each mark with `appearance`, a shared `VectorPaintEntry` whose
role is `fill` or `stroke` according to `edge`. It retains `paint`, `opacity`,
`blendMode`, `visible`, `style`, `stylePatterns` and edge `width`. Paints include
portable gradients, native pattern fills, imported raster patterns and editable
vector tiles. Texture payloads use the existing native resource table. Empty paint
explicitly erases a region, including its effects.

New fill marks also store `region`, an immutable closed `VectorPath` in the owner's
source-local coordinates. Its even-odd coverage includes holes. Evaluation resolves
the original seed and the interior probes of all current faces contained in that
coverage, even when a new internal face no longer touches the original source.
The latest resolving mark wins. Repainting one face removes older assignments only
when they resolve exclusively to that face, preserving split siblings. Missing
owners keep marks dormant. This spatial rule is deterministic across save/reopen;
it does not promise topology identity under arbitrary source deformations.

Gradients are frozen against the original region bounds in source-local paint
coordinates. Derived region paths use that same source transform, preserving paint
continuity after division. Effects and compositing parameters belong to each
region. Retained coverage is capped at 65,536 anchors across all marks and is
included in history memory accounting. Derived part caches are bounded separately.
Old readers reject payload version 2 rather than silently dropping rich appearance;
new readers preserve old marks without inventing coverage. The outer vector and
raster document envelope versions do not change.

The shared renderer and SVG/PDF preparation consume ordinary derived filled paths
and stroke fragments; saving the native document retains the sources and marks.
Interchange does not retain Live Paint editability. **Path → Expand Live Paint**
replaces source children and marks with ordinary filled/stroked paths in one undo
step, preserving the group's identity, transform and compositing properties.
Generated object/path IDs avoid existing artwork and resource IDs. Empty appearance
becomes an empty group; undo restores hidden source data and dormant marks too.
Native save/reopen supports both states. Ordinary Ungroup remains refused on a
retained group; expanded groups follow the usual mask/effect/opacity restrictions.
The [independent acceptance matrix](../../tool/validation/live_paint/README.md)
verifies native round trips, exact expansion/undo and SVG/PDF vector appearance.

<a id="ordered-object-paints-unpublished-version-1"></a>

## Ordered object paints

An optional object `paintStack` array stores back-to-front paints without source
geometry. An absent or empty list means the existing fill-then-stroke order.
Every nonempty list has exactly one `primaryFill` and one `primaryStroke` entry,
plus zero or more `fill`/`stroke` entries, with at most 32 entries total.

Primary entries reference the owner's existing paint
fields. Other entries contain `role` and `paint` (the ordinary `VectorPaint`
codec). Additional strokes also store `width`, finite and between zero and
1,000,000 local units. Their cap/join/alignment/dash settings follow the source.
Additional fills use width one internally and omit it. Unknown roles, duplicate
primary slots, missing primary slots and invalid widths fail validation.

Every entry can additionally store `opacity` (finite, zero through one, default
one), `blendMode` (the shared named layer blend mode, default `normal`), `visible`
(default true), `style` (the common layer effects and advanced blending codec)
and `stylePatterns` (the common embedded pattern payload). Defaults are omitted.
Primary slots may own these composition fields, but cannot own `paint` or
`width`. A pass's effects and opacity apply before the owner's composition.
Hidden passes retain their paints and effect resources for subsequent editing.

The stack belongs to shape, path or text content with no child artwork. It does
not supply geometry to image, mesh, Live Paint, artboard or adjustment objects.
Paint resources, profiles and pattern artwork follow the same native ownership
and duplication rules as ordinary paints. Runtime-derived paint passes are not
stored. Object transforms, clipping, effects and compositing remain outside the
ordered passes. Geometry is retained once; undo retains immutable paint recipes.

Appearance recipes use the optional `paintStack` field. An empty list clears
the target stack. A partial recipe that omits the field preserves the existing stack.

Explicit paint-stack expansion writes ordinary groups and independent paint
objects; it has no new native field. The original object identity and composition
remain on the outer group. Hidden/empty paints, effects and retained text/brush
content remain editable children. Their paths, flow paths and pattern artwork
receive independent identities.

<a id="document-symbols-unpublished-version-1"></a>

## Document symbols

`scene.symbols` is an optional list of `{id, name, artwork}` definitions. `artwork`
is an ordinary object tree in definition-local coordinates. Instances store only
`symbolId`, plus their own object identity, placement and outer composition. A
bound definition is derived at scene construction and never serialized inside an
instance. Definitions without instances remain stored in `.fvector` version 1.

References must resolve to exactly one document definition. Definitions cannot
contain symbol references or artboards, including in masks or paint tiles.
Instances cannot also own geometry, text, meshes, sources, paint stacks, brushes,
width profiles or children. At most 256 definitions and 10,000 artwork nodes per
master are admitted, within the existing envelope limits. Paths are immutable
owned values. Definition replacement updates all references in one undo step.

When pasting, equal master definitions can be reused. A conflicting definition
gets a new ID together with the references to it.

SVG/SVGZ preserves admitted ordinary symbol references with standard `defs/use`;
other symbol appearances and PDF expand to independent artwork. See the transfer
rules below and [the editing contract](../features/vector-symbols.md).

### Scoped symbol overrides and detachment

An instance may store `symbolOverrides`, an object keyed by master object ID.
Each value has optional `fill`, `stroke` (ordinary `VectorPaint` JSON) and `visible`
(boolean) fields. Absence inherits the current master; a none paint explicitly
suppresses that primary channel. Only solid/gradient/none paint is admitted; no
external pattern or tiling resource is accepted in an override. At most 256 target
entries are allowed. Unknown fields are rejected.

Targets are ordinary master tree objects, excluding mask and tile internals.
Missing target IDs remain dormant. Paint fields on a target that no longer has
paintable geometry remain dormant, while its visibility override still applies.
Reset removes overrides explicitly. The master definition is never rewritten by
an instance override. Detached content resolves overrides, removes reference and
override fields, and renews all owned identities beneath the original instance
composition. Exact undo retains the original reference and dormant entries.

### Symbol resource admission and SVG transfer

Definitions are validated before geometry is
frozen, with separate per-master, aggregate-table and repeated-instance budgets
specified in [document symbols](../features/vector-symbols.md). Missing,
duplicate and recursive definitions are invalid. Clipboard conflict remapping
changes the definition identity while keeping master-relative override targets.

Supported SVG/SVGZ exports use standard `defs/use`, preserving instance identities
and library references via `data-focale-symbol-id`. Globally unique SVG content IDs
replace definition-local object IDs. Differing inherited contexts are separate
masters on import. Overrides/procedural appearances and PDF expand explicitly;
the native project remains the complete authoring representation.

<a id="named-document-colours-unpublished-version-1"></a>

## Named document colours

`scene.colors` is an optional list of `{id, name, color, ink?}` definitions. `color` is
the existing portable-colour JSON record: exact profiled components plus portable
working RGB. The table admits at most 1,024 unique nonempty IDs; IDs/names are at
most 256 characters. Unused definitions remain stored. A solid paint may contain
`reference: {id, tint}`, where `tint` is finite and within `[0, 1]`. The usual
`color`/`exactColor` paint fields retain its resolved appearance. Binding resolves
the authoritative definition in the document profile before rendering or editing;
missing references and references on nonsolid paints are rejected. Derived
bindings are never embedded in paint JSON.

Process-colour tint interpolates components toward paper white, or multiplies
CMYK ink amounts toward zero. A spot definition evaluates its retained `ink`
function instead. Alpha is unchanged. The [colour contract](../features/document-colors.md)
describes supported channels, immutable binding, workspace merging and limits.
A copied named colour retains its tint. Conflicting destination IDs are remapped.
Application appearance presets intentionally retain independent resolved values.

<a id="linked-document-graphic-styles-unpublished-version-1"></a>

## Linked document graphic styles

`scene.graphicStyles` is an optional list of `{id, name, appearance}` recipes.
`appearance` contains every field of the complete appearance contract: primary
and ordered paints, stroke settings, paint opacity, object opacity/blending,
isolation and object style/textures. Geometry, content, masks, smart filters and
placement are not part of a recipe. Each linked drawable stores `graphicStyleId`
alongside resolved appearance fields. Derived definitions are not repeated in
object JSON. Missing, duplicate and incompatible references fail explicitly.

There are at most 256 styles with nonempty IDs/names of at most 256 characters.
Recipes may reference named colours but cannot contain linked styles or symbols.
The [document library contract](../features/document-colors.md#linked-graphic-styles)
defines resource limits, immutable tile ownership and local-detachment behavior.
Unused definitions remain saved. The clipboard carries used styles
and their colour dependencies once, remapping conflicts on paste.

Recolour Replace redirects references while keeping the old colour definition;
Merge redirects and removes it. Both preserve local tints. Recipes, masters and
artwork participate in one history transaction. The `.focale` outer archive is
unchanged; an editable placed vector contains this complete version-1 project.

SVG/SVGZ and PDF export explicitly resolve colour/style links before other
appearance projections. Their output contains ordinary paints and composition,
without these native tables or identities. PDF additionally retains named ink
spaces and exact tint components. A single imported PDF spot ink creates its
explicit named colour; import does not infer libraries from matching process paints. Layered and raster exports follow their existing
conversion policy and disclose lost libraries, including unused definitions.
See the [interchange matrix](../features/document-colors.md#interchange-contract)
for native transfer conflict rules and each destination's scope.

<a id="retained-object-blends-unpublished-version-1"></a>

## Retained object blends

An optional `blend` field on an ordinary group stores `{version: 1, steps,
orientation, spacing?, spine?}`. The group owns exactly two source children;
generated intermediates are derived and never serialized. `steps` is an integer
from 1 to 128. Absent `spacing` selects count mode; present spacing is finite,
positive and at most 1 billion local units. Equal-length spacing intervals may
produce zero intermediates, but never more than 128. `orientation` is `fixed`
or `tangent`. The optional `spine` uses the native path codec with one open
contour, 2–512 anchors and finite control coordinates within ±1 billion units.

The source correspondence, work and placement contract is documented in
[object blends](../features/object-blends.md). A blend cannot also own shape,
path, text, placed-source, mesh, adjustment, artboard, symbol, Live Paint,
glyph-program, ordered-paint, retained-stroke or Boolean source geometry.
Ordinary outer group transforms, opacity, masks and effects remain supported.
The default spine is derived from source geometry centres. Custom spine
stationing moves the interpolated source-centre pivots, including both endpoints.

The blend owns its spine and source identities. Duplicate private object IDs
are rejected even when those children are hidden from the parent editing tree.

Source paint references bind to the document palette/styles before evaluation.
The document interpolation profile, caches and generated paths are not stored in
`blend`. Reopening rebinds and validates the complete source/recipe pair. SVG,
SVGZ and PDF preparation derive ordinary artwork through the shared appearance;
export review discloses loss of the live relationship. Native projection keeps
the editable version-1 source instead of misrepresenting it as an ordinary group.
Explicit expansion removes `blend` from the selected owner, retains its outer
composition and gives all generated children/path resources fresh identities.
It does not discard unused document libraries. Save/reopen, clipboard conflicts,
CMYK source bindings, malformed envelopes and retained/expanded SVG/PDF output
are covered by the [blend acceptance contract](../features/object-blends.md).

<a id="retained-object-repeats-unpublished-version-1"></a>

## Retained object repeats

An ordinary group can retain a `repeat` recipe and exactly one canonical source
child. The recipe has `version: 1` and one of these kind-specific payloads:

```json
{"version":1,"kind":"grid","rows":2,"columns":3,"step":[30,35]}
{"version":1,"kind":"radial","count":8,"center":[100,80],"angle":6.283185307179586}
{"version":1,"kind":"mirror","center":[100,80],"angle":1.5707963267948966}
```

Rows, columns and count are integers. Grid dimensions are positive with a product
at most 256; radial count is 2–256 and mirror count is implicitly two. Steps and
centres are finite local coordinate pairs bounded to ±1 billion. Angles are
radians within ±2π. Grid ordering is row-major, radial instances rotate with the
orbit, and mirror instances reflect across the line through `center` at `angle`.
Full signed turns omit a duplicate endpoint; partial sweeps include both endpoints.
Zero steps and zero sweep are valid. The first instance preserves the authored
source transform exactly. Generated instance translations and linear coefficients
are separately validated before copying, under the
[repeat resource contract](../features/object-repeats.md#limits-and-persistence).

The owner retains ordinary outer transform, opacity, masks and effects. It cannot
also contain shape/path/text/source/mesh/artboard/adjustment content, Live Paint,
a blend, symbol instance, positioned glyphs, ordered paints, retained width/brush
strokes or Boolean composition. The source cannot contain artboards or backdrop
adjustments. Generated objects, evaluation caches and derived profile bindings
are not serialized. Unknown recipe versions/kinds, malformed controls and invalid
source relationships fail admission instead of dropping the construction.

Copies remap private source identities and retain used document resources.
SVG and PDF export resolve repeats to ordinary instances.

Explicit expansion removes `repeat` from selected owners, preserving their outer
composition and creating fresh owned source copies. Document libraries remain
linked. Nested source constructions remain independently live until explicitly
expanded themselves; export-only projection resolves them recursively. The
[repeat acceptance contract](../features/object-repeats.md) covers actual native
files, clipboard library conflicts, undo, resource limits and independent SVG/PDF
rendering. Expansion introduces no additional persistence fields.

<a id="retained-geometry-effects-unpublished-version-1"></a>

## Retained geometry effects

An explicit path object may store `geometryEffects`, an ordered list of at most
eight records. An absent field means no effects; a present null or malformed
list is rejected. An offset record has these required fields:

```json
{"version":1,"kind":"offset","amount":8.0,"join":"round","miterLimit":4.0,"enabled":true}
```

`amount` is finite within ±1e6 local units. `join` is `miter`, `round` or `bevel`;
`miterLimit` is finite in [1, 1000]. `enabled` is a Boolean. Unknown versions and
kinds fail rather than silently disabling an operation. Recipes store neither
identities nor generated geometry. The ordinary `path` is the immutable editable
source; its fill interpretation remains authored. Generated geometry is rebuilt
and validated on admission, including owned masks/tiles and unused masters.

The same recipe version also supports `roundCorners` and `bend`.

```json
{"version":1,"kind":"roundCorners","amount":8.0,"enabled":true}
{"version":1,"kind":"bend","amount":1.0,"enabled":true,"spine":[{"x":0.0,"y":30.0,"outX":30.0,"outY":-5.0},{"x":100.0,"y":30.0,"inX":-30.0,"inY":-5.0}]}
```

For `roundCorners`, `amount` is a finite radius in [0, 1e6]. For `bend`, it is
finite height scale in (0, 100], and `spine` owns 2–64 ordinary anchor records.
Positions and optional incoming/outgoing coordinate pairs must be finite and
within ±1e9, including absolute control positions. Handle coordinates are relative
to each anchor. Optional `type` uses the ordinary `corner`/`smooth` anchor enum.
The spine is implicitly open and has no path/object ID, name or external guide
reference. `join`/`miterLimit` are offset-only fields. Unknown kinds/versions still
fail explicitly. Corner rounding requires linear contours; bending requires closed
source artwork and a regular smooth open guide. Full geometry admission applies on
reopening as well as interactive edits; invalid active geometry is never cached.

Geometry runs before paint/stroke, clipping, raster effects and outer placement.
It cannot coexist with retained width/brush bindings or non-path source content.
The [geometry-effects contract](../features/geometry-effects.md) defines source,
output, cumulative work and coordinate budgets. Complete failure rejects the
project/edit; there is no stale output or partial path fallback.

SVG and PDF export resolve these effects to derived geometry. An editable
placed source retains the recipe.

<a id="authored-gradient-mesh-grids-unpublished-version-1"></a>

## Authored gradient mesh grids

An authored `object.mesh` variant stores `kind: "grid"`, internal `version: 1`,
`2` or `3`, integer
`rows` and `columns` (2–12 inclusive), row-major `points: [[x,y], …]` and packed
ARGB `colors`. Both arrays have exactly `rows * columns` entries. Positions are
finite and bounded to ±1e9; colours are integers from 0 to `0xffffffff`. Grid
records contain no document identities and no persisted triangle/sample cache.
Unknown kinds/versions, malformed pairs and excessive dimensions are rejected.

Version 1 retains implicit straight cubic boundaries and bilinear geometry.
Version 2 requires a row-major `handles` array with exactly `rows * columns`
entries. Each entry stores optional `left`, `right`, `up` and `down` numeric
`[dx,dy]` offsets relative to its node. Absent directions default to one third of
the adjacent chord; a direction without an adjacent node must not be stored.
Unknown directions, malformed pairs, nonfinite/oversized relative or absolute
controls and derived Bernstein hulls outside ±1e9 are rejected. Version 1 does
not accept a `handles` field.

Version 3 adds an explicit `interpolation` (`coons` or `smoothTensor`) and built-in
`colorProfile` identity. Its optional `exactColors` array has one nullable
`ProfiledColor` record per node. A retained exact record applies only while its
packed `argb` agrees with that node's `colors` entry; a packed color edit replaces
only the changed node's exact value. Geometry edits retain all process components
and floating alpha. Optional `handles` follow the version-2 layout. Versions 1/2
reject these new interpolation/color fields instead of misinterpreting them.

Smooth tensor geometry retains shared cubic boundaries and gives each corner
zero mixed derivatives. Color/alpha components use geometry-scaled, limited
Hermite slopes in the selected process space, then convert for display. A
single-cell axis uses endpoint secants. Smooth components must be normalized;
unavailable profiles, unqualified degenerate color tangents and nonfinite
derivatives reject. Existing Coons grids keep their prior default behavior.
Topology insertion samples the old colors and rebuilds smooth cells and slopes;
it does not inherit Coons' exact polynomial-restriction guarantee. Constant channels
and alpha stay exact through sampling/insertion. The `pdfDeviceGray` value profile
retains encoded neutral gray separately from gamma-2.2 gray. PDF shadings retain
supported RGB/CMYK/device-gray components at 16 bits, with precise alpha masks.
The AI adapter admits simple smooth tensor grids with unit weights and constant
corner alpha, preserving native cells and source identities. Broader profiles,
nonuniform placement and parameterized topology changes remain integration work.
New regression execution is deferred to final validation.

Cubic boundaries are shared by adjacent Coons patches. Their numeric 4×4
Bernstein nets are derived, never persisted. Straight display sampling uses eight
subdivisions per direction; cubic records use sixteen (at most 31,329 vertices
and 185,856 indices). These display triangles are not authored topology.
Shared colours interpolate encoded RGB and alpha. Row/column insertion restricts
the existing geometry and stores the resulting new source nodes/handles, with
one encoded-colour rounding step; it does not store an insertion recipe. Node and colour edits preserve
row/column ownership. Legacy triangle meshes omit `kind` and retain their
`points`, `colors` and `triangles` fields.

Mesh source plus possible derived storage participates in aggregate resource and
history budgets. PDF writes sampled type-4 triangles and does not preserve this
editing topology. SVG/SVGZ export embeds bounded PNG images and retains outer
placement, opacity and masks. Export review distinguishes retained native controls,
PDF triangle conversion and SVG rasterization, including auxiliary masks and
vector tiles. Mesh-bearing symbols expand for SVG. Neither interchange importer
reconstructs authored rows, columns or cubic handles. See the
[authoring contract](../features/gradient-meshes.md) for limits and controls.

<a id="linked-text-frames-unpublished-version-1"></a>

## Linked text frames

`object.text.frames` stores the self-contained ordered rectangular collection
defined in [the common text format](focale.md#linked-text-frames). The object owns
one source string and rich style ranges. Each frame has a story-local identity,
dimensions and affine placement. Copies may retain those local identities because
there are no cross-object frame references. Layout fragments and connections are
derived; oversized or unplaced text remains in the source.

### Text wrapping

Optional `text.wrap` stores a margin in local units (0–2,000) and a snapshot of
the exclusions around which the text flows. Version 1 stores rectangular
`obstacles` as `[left, top, right, bottom]`. Version 2 adds `mode: "contour"`
and a `contours` array alongside the rectangle fallbacks. A story admits up to
256 obstacles and contours combined and 16,384 contour vertices. See the
[wrap codec](../../lib/features/text/domain/text_wrap_settings.dart).

<a id="named-text-styles-unpublished-version-1"></a>

## Named text styles

Optional `scene.textStyles` stores at most 256 unique definitions. Each record has
an `id` of 1–128 code units, a nonblank `name` up to 256 code units, `kind`
(`character` or `paragraph`) and one `style` object using the existing typed
formatting fields. A definition cannot contain another named-style reference.
Unused definitions remain stored; unknown kinds and malformed values are rejected.

`TextContent.characterStyleBinding` and `paragraphStyleBinding` link the base
styles. A character/paragraph range's style may instead contain `namedStyle`.
Each binding stores `{id, overrides: [...]}` with unique, recognized formatting
keys. Current local values remain in the ordinary style fields. The authoritative
library replaces non-overridden fields on publication; a previous resolved
reference used to detect local edits is derived state and is not serialized.
Packed and exact colour keys are overridden together. Structured values are
whole-property overrides, not nested patches. References must resolve to the
correct family before a scene becomes editable.

Copies carry the used text styles and remap conflicting IDs with their users.
See [named text styles](../features/named-text-styles.md).

<a id="editable-text-path-sources-unpublished-version-1"></a>

## Editable text path sources

Optional `text.flow.source` contains `objectId`,
`contours` and `offset`. The identity is a nonempty string of at most 128 code
units. `contours` contains 1–256 unique zero-based source contour ordinals, each
at most 100,000; along-path flow selects exactly one. `offset` is an invertible
six-number affine matrix in the common `[a,b,c,d,tx,ty]` order, with finite
coefficients of magnitude at most 1,000,000,000. Derived publication bookkeeping
is never serialized. The embedded path remains the last complete local geometry.

Bindings target non-text paths or parametric shapes in the same owned artwork
namespace. Symbol masters, masks, pattern tiles and retained blend/repeat sources
resolve independently. Publication uses authored editable geometry, before live
geometry effects. Source geometry/placement changes refresh dependant text;
explicit text movement updates its relative offset. A removed, singular or
incompatible source detaches during editing, preserving text and the last snapshot.
Native decoders reject invalid declared bindings instead of repairing file damage.
Contour ordinals follow valid replacement contours at the same positions; missing
or no-longer-usable contours detach. This is not persistent topology tracking.

Complete copies remap both object identities. A standalone text copy detaches.
Shared photographic placement retains a complete linked selection as one
embedded `.fvector` source. Ordinary text projection detaches.
Portable action recipes do not store document-owned source references.

SVG/PDF export review reports geometric text flow as an image, including its
actual raster dimensions. Native source and links remain unchanged. Eligible
explicit outline conversion produces ordinary font-free curves. See the
[ownership and shaping contract](../features/text-path-sources.md).

<a id="named-printing-inks-unpublished-version-1"></a>

## Named printing inks

A solid paint optionally stores `ink: {space, tints}`. `tints` contains one finite
number in `[0, 1]` per named component. The authoritative `space` retains a PDF
Separation or DeviceN resource independently of source references, alongside
the ordinary packed/process preview. A named colour definition may also carry
`ink: space` for
a single ordinary plate whose name equals the definition name. Changing its
name preserves the function; redefining its base alternate creates a linear
spot function. Palette binding supplies the paint's tint.

Resources use a typed JSON value tree: primitive null/boolean/number;
`["name", string]`, `["string", base64]`, `["array", items]`,
`["dictionary", object]`, and `["stream", dictionaryRecord, base64]`. Streams
retain filters and decode parameters; lengths are derived at PDF serialization.
References are resolved before capture and streams receive destination object
identities on export. Resource traversal is bounded to depth 32, 4,096 visits
and an 8 MiB byte budget; standalone stream decoding is bounded to 8 MiB.
Names contain at most 256 nonzero PDF bytes; UTF-8 names have a Latin-1 fallback
for legacy sources. At most eight components are admitted; marking plate names
are unique, while `/None` may repeat to carry alternate-function inputs. `/All`
registration and `/None` retain their PDF identities; they are not ordinary
authorable spot swatches. All-None paints have a transparent canvas preview.

The shared evaluator supports the already admitted exponential, stitching,
bounded calculator and linear sampled tint functions. DeviceN attributes,
alternate profiles and function streams survive round trips. Solid fills and
strokes, including owned vector artwork, are covered; gradient stops, meshes
and image sample planes do not gain ink ownership from this field. Their
existing alternate-colour import remains appearance-only.

`fillOverprint`, `strokeOverprint` and `overprintMode` remain the existing object
fields. Selection controls edit supported writable drawable owners atomically.
SVG has no equivalent print-plate representation and blocks retained ink paints;
the explicit raster export choice keeps only ordinary RGB appearance.
The `.focale` outer archive version is unchanged; nested editable vectors retain
their complete version-1 ink payload. See [printing inks](../features/vector-printing-inks.md).

## Retained Illustrator source

The optional `aiOrigin` record preserves the Illustrator container and the scene
as it appeared at import. The editable project scene records subsequent changes.
The [AI origin codec](../../lib/features/documents/domain/ai_origin.dart) defines
the following fields.

| Field | Stored meaning |
| --- | --- |
| `bytes` | Original container, up to 20,000,000 bytes, using the shared binary-resource encoding. |
| `baseline` | Imported scene used to identify edits. |
| `limitation` | Reason the whole document used its PDF compatibility artwork, when applicable. |
| `sourcePath` | Source location used to resolve relative links. |
| `preservedObjects` | Locked owner IDs and their individual native editing limitations. |
| `retainedEffects`, `nativeOrigin`, `effectNotice` | Verified Focale authoring data, its optional original native source and a diagnostic when retained data could not be used. Nested retained origins are rejected. |

A linked image can store `source.previewOnly: true` when its bytes are only a
preview. In that case the project's `byteLength` can be unknown. Refreshing or
incorporating the original requires access to the linked file. Decoding the project
reads the stored preview without opening the external path.

An AI file authored with retained Focale effects can carry a compressed
`AiKitHost_FocaleEffects` stream containing a complete `.fvector` envelope
(32 MiB decoded, 20 MiB of shared resources). Its SHA-256 binding covers the
snapshot and the canonical native/PDF objects. An external edit that invalidates
the binding causes Focale to import the current artwork. See
[native AI editing](../adr/0444-complete-native-ai-integration.md),
[preserved owners](../adr/0447-preserved-native-ai-owners.md) and
[retained AI effects](../adr/0448-retained-ai-effect-authoring.md).

<a id="retained-image-tracing-unreleased-version-1"></a>

## Retained image tracing

A generated group may contain `imageTrace` with exactly `version: 1`, `source`
and `options`. The source uses the existing `VectorSource` encoding and shared
binary-resource table; it must be a complete embedded raster, never a linked
preview. Generated ordinary path/group children provide the rendered snapshot.
They are private to tracing until explicit expansion removes `imageTrace`.

The options object contains exactly `version: 1`, `mode` (`monochrome` or `color`),
`geometry` (`regions`, `centerlines` or `variableCenterlines`), `threshold` (integer 0–255), `colors`
(integer 2–32), `noiseRadius` (integer 0–2), `minimumArea` (integer 1–4096),
`curveTolerance` (finite 0–0.45), `maximumDimension` (integer 0–1024, zero means
original pixels), `strokeWidth` (finite 0.1–256), boolean `ignoreWhite`, and
`palette` (empty or 2–32 portable `ProfiledColor` records). Inactive controls remain
stored. Unknown versions/fields and unresolvable palette colours are rejected.

A trace owner cannot also own a path, shape, text, raster placement, mesh, symbol,
Live Paint, blend, repeat or another retained geometry construction. Its completed
children admit at most 8192 nodes, depth four and 65536 anchors; they cannot own
nested image traces, raster sources or other live constructions. Placement-only
edits reuse already owned child collections. Retained source bytes and recipes
contribute to history costs; unchanged embedded originals are shared.

SVG/PDF explicitly project generated geometry and omit the recipe and hidden raster.

<a id="freeform-gradient-controls-unreleased-version-1"></a>

## Freeform gradient controls

An object's `mesh` may contain exactly `kind: "freeform"`, `version: 1`, `bounds`
(`[left, top, width, height]`), `points` (`[[x,y], ...]`), `colors` (packed ARGB),
`spreads` (finite 0.05–2 diffusion weights), and `lines` (`[[start,end], ...]`).
There are 2–32 points and at most 64 undirected, nonduplicate lines with distinct
valid endpoint indices. Positions are finite local coordinates bounded to ±1e9;
the fixed domain has finite sides of at least 1e-6 and bounded edges. Controls may
move beyond the domain while the painted area and clipping remain unchanged.
Arrays are independently owned; unknown fields/versions and excessive dimensions
are rejected before copying. The record contains no triangles or derived samples.

Source points, diffusion and connections define premultiplied encoded-sRGB colour
interpolation by inverse squared normalized distance; lines contribute their
nearest interpolated colour. Coincident constraints are averaged deterministically.
Display and print samples are derived from the control points and lines.
