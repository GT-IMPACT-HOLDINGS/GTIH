# Activity Whiteboard · Provenance POV

## Statement

The team shall be able to tell which Value Stream a Value Proposition belongs to, which activity a branch came from, which owner is associated with an activity, which task a moving marker belongs to, and what caused a run to complete or be discarded.

## Requirements

- Each Value Stream shall have a stable serial. Each Value Proposition within it shall have a stable in-stream serial. The default title `Value Proposition xxxx:yyy` shall encode those serials; renaming a Value Stream or Value Proposition shall not change those underlying identities.
- Each Value Proposition shall maintain its own activity identities and parent relationships. An activity’s order shall be derived from its parentage. Forward links shall express dependency and shall leave hierarchy order intact.
- Expanding a leaf shall record the preserved continuation with a prime-marked name and shall preserve that continuation’s owner from the parent. The newly introduced sibling shall start without an owner. Parent–child links shall remain the source of structural provenance for the branch.
- Each run shall originate one task within that Value Proposition. All moving or waiting markers created by expanding that task’s work shall carry its visible task ID. At a join, the surviving branch markers for that task shall resolve to one continuing task within the same Value Proposition and run.
- The simulator shall associate each traversal with its source and destination. When a branch subtree is removed, work still inside it or traveling into or out of it shall be discarded. Branch work that has already arrived outside the subtree shall retain its arrival. The join shall use only the surviving work. Primed activities that still have siblings shall not be removable.
- If deleting a subtree removes the task’s last remaining work, the Value Proposition shall record one discard and stop that run. Successful passage through the completion endpoint shall record one completion. Done leaves and done ancestors shall remain marked for the remainder of that run.
- A Value Proposition’s seed shall determine the sequence of traversal times. The same starting structure, seed, and sequence of edits at the same simulation times shall reproduce the same run.

## Acceptance example

Expand an owned activity with a post-completion step and verify that the primed child keeps the owner while the new sibling starts unassigned, and that both markers retain the original task ID if the expand happens on active work. Remove the non-primed sibling while its marker is still traveling; the primed survivor shall keep that ID and be able to continue. Removing the primed child while the sibling still exists shall be refused. If the edit instead removes the last remaining work, the run shall end as discarded.
