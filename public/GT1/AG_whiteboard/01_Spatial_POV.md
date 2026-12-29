# Activity Whiteboard · Spatial POV

## Statement

The team shall be able to see and reshape the route work takes through software development pipelines. The simulator shall be a single-page application built with HTML, Bootstrap, and TypeScript. Value Streams group related Value Propositions; each Value Proposition is an activity graph rendered on its own SVG whiteboard.

## Requirements

- The whiteboard shall present a two-level accordion: an outer accordion of **Value Streams**, and within each Value Stream an inner accordion of **Value Propositions** (activity graphs). Users shall add Value Streams from the page header and add Value Propositions from a Value Stream header. New panels shall open expanded; users shall expand or collapse each panel independently. Value Stream and Value Proposition names shall be editable in their headers. Each new Value Proposition shall be titled `Value Proposition xxxx:yyy`, where `xxxx` is the Value Stream serial and `yyy` is the serial of that proposition within the stream.
- Header actions shall use compact glyphs: `+` to add a Value Stream or Value Proposition, a trash glyph to remove one, and a single play/pause glyph on each Value Proposition header. Remove controls shall sit immediately left of each panel’s collapse/expand control.
- Each new Value Proposition shall contain four order-1 activities in sequence: High Level Design → Detailed Level Design → Implementation → Functional Testing. The final stage shall lead to a completion endpoint.
- The whiteboard shall display activity names and forward arrows. Hierarchy **order** shall not be shown as text; it shall be encoded by wireframe stroke thickness. Order-1 stroke width shall scale with the deepest order present in that graph; deeper orders shall step thinner toward a fixed minimum.
- Color and state indicators shall distinguish owned vs unowned, active, waiting, resource-starved, editable, locked, done, and frozen activities. Waiting join markers and left-to-right work fills shall be visible on the SVG.
- Expanding an editable leaf shall use one of three modes: **pre** (new activity before a primed continuation), **post** (primed continuation then new activity), or **parallel** (primed continuation beside a new activity). Child activities shall be one order deeper than their parent. The preserved continuation shall carry a prime mark in its name (`A` → `A'`, `A'` → `A''`, …). New branches shall take over the parent’s route to the next successor; each leaf in the resulting subtree shall lead to that successor. This shall apply recursively.
- Removing an editable subactivity shall remove its descendants. Primed activities shall not be removable while any sibling remains. If a parent loses its last child, its direct forward route shall be restored.
- Activities (other than the completion endpoint) shall accept an owner from a fixed owners palette by click or drag. Unassigned wireframes shall be gray; assigned wireframes shall be green. The primed child of an expansion shall inherit the parent’s owner; a newly introduced sibling shall start unassigned.

## Acceptance example

Within a Value Stream, open a Value Proposition and expand Implementation in parallel into `Impl'` and Build UI, then expand Build UI with a post-completion into `Build UI'` and Connect UI. `Impl'` and the Build UI leaves shall sit one and two orders deeper than Implementation, with stroke weight thinning by order, and shall converge on Functional Testing (still order 1). `Impl'` shall keep Implementation’s owner if one was set; Build UI shall start unassigned. Removing `Impl'` while Build UI still exists shall be refused.
