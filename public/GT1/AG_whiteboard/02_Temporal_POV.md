# Activity Whiteboard · Temporal POV

## Statement

The team shall be able to watch one task per Value Proposition progress through its activity graph and observe how parallel work, live edits, resource (owner) availability, and joins affect when it can continue.

## Requirements

- A single play/pause glyph on each Value Proposition header shall control that graph’s run: from idle it shall start a single-task run at High Level Design; while running it shall pause; while paused it shall resume; after completed or discarded it shall start a fresh single-task run. Each Value Proposition shall run on its own simulation clock.
- Each activity work step shall take a separately sampled duration within a configurable global velocity range (default 5–8 seconds), shown as a left-to-right gray fill of the active leaf.
- Work shall execute only on leaves that have an owner. A leaf that is ready according to the graph but has no owner shall hold its token and blink slowly until an owner is assigned; assigning an owner shall allow departure. Clearing an owner on a leaf that is in progress shall stall that work back to a ready token at the leaf.
- During a running or paused simulation, structural edits shall be permitted only at active activities and activities reachable downstream from any active activity, including leaves that currently hold ready or waiting tokens. A traversal keeps its source activity active until it arrives. Before a run or after a reset, the full graph shall be available for editing.
- Expanding an active leaf shall follow the chosen mode: parallel shall replace an in-progress traversal with work on the owned child(ren) and leave unowned siblings ready/starved; post shall continue work on the primed child toward the new successor; pre shall not be allowed while the leaf is already active. At a join, early arrivals shall wait until all surviving branches of the task reach the same destination.
- When a leaf finishes its work step, it shall be marked done. When every leaf descendant of a shared ancestor is done, that ancestor (and further ancestors as applicable) shall be marked done with the same done fill and a two-second sparkling star shine on newly completed ancestors.
- When all required work through Functional Testing and its branches finishes at the completion endpoint, the simulation shall stop, mark the task completed, and collapse that Value Proposition panel automatically after a 60-second delay. Manual expansion or collapse shall affect visibility only.
- After a run completes or is discarded, the Value Proposition shall be frozen: structural edits are not permitted until Reset clears the run state (a fresh run via the play glyph also clears prior run markers).

## Acceptance example

Run a Value Proposition with two Implementation branches after assigning owners. The first branch to reach the testing join shall wait for the second. One task shall then enter Functional Testing. An unowned ready leaf elsewhere shall blink and not fill until an owner is assigned. After both Implementation leaves finish, their shared Implementation ancestor shall show as done with a brief sparkle. After completion, the Value Proposition panel shall collapse and no second task shall enter automatically.
