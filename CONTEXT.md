# Mossbase

Mossbase is an agent-native knowledge compile runtime. Immutable evidence is compiled into a markdown wiki and kept fresh; the filesystem is the knowledge base.

## Evidence

**Source**:
The immutable evidence Mossbase acquires, identified by content hash. The same bytes are one Source; new bytes are a new Source even at the same locator. Compile does not read these bytes directly. A catalog Source is a hashable snapshot file, not a live warehouse connection. A pack may suggest an ordinary Topic as a wiki entry to a multi-node Source; that Topic is a Page, not the book.
_Avoid_: Resource, Document, file (as identity), Work, edition (as Source identity), dataset (as a live connection), Body (as identity)

**Locator**:
A filesystem path or URL that resolved to a Source. Many locators can point at one Source. A locator is not an identity.
_Avoid_: Source (as the path itself), URL (as identity)

**Outline**:
The contents tree of one Source — a facet, not a peer object. One Source has exactly one. It lives as a human-readable markdown catalog (titles, anchors, page ranges) under `sources/`, not as a Page. It does not contain node bodies.
_Avoid_: View, Work, Reading, SourceBundle, StructureTree, Body

**Body**:
The derived, editable text of one Outline node, living under `sources/`. Not a Page and not an identity. Compile reads Body. Human edits do not create a new Source. A Page compiled from edited Body still cites the Source and node, and is marked as body-edited. The CLI command `extract` is how Body (and Outline) are produced, not the name of this artifact.
_Avoid_: Extract (as the artifact), View, Source (as the text), transcript, prepared copy, chapter file (as a Page)

**Span**:
One Outline node, and the unit of one Compile step. The text of a Span is that node’s Body file. `--spans 3-5` means nodes 3, 4, and 5 as three steps. A physical page window is just a kind of node when no layout skill exists. A short document is one root node and one Body file.
_Avoid_: Chapter (as a core type), CompilationUnit, page window (as a separate noun), range (as a Span)

## Wiki

**Page**:
One OKF markdown file and one identity. The unit of query, link, merge, and Revise. A heading inside a Page is structure, not a second identity. Packs decide what a Span writes: a book chapter writes concept Pages (the chapter itself is not a Page); a table writes a Table Page; a figure inside a book writes none; a loose image writes one Page.
_Avoid_: Concept (as a separate identity), heading (as identity), article, wiki page (as a second noun), index.md

**Index**:
A generated navigation file (`index.md`). Not a Page: not an identity, not mergeable, not what concept search is for.
_Avoid_: Page, catalog (as the folder listing)

**Redirect**:
A stub left at a merged-away path so old links still resolve. Not a Page: not an identity, not searchable, not mergeable again.
_Avoid_: Page, alias (as a second identity)

**Pin**:
A region of a Page or of Body marked as human-judged. Compile must not overwrite a Page Pin. Re-structure must not overwrite a Body Pin. A conflict becomes lint, not a silent edit. Void removes Body Pins so extract can run again.
_Avoid_: lock (the vault write lock), freeze, verified (as a second noun — `verified.by: human` is how a Pin is stored)

## Writes

**Ingest**:
The user-facing operation that takes a locator, acquires a Source, structures its Outline, and Compiles Spans into Pages. Not a synonym for Compile — Compile is the last phase.
_Avoid_: read, import (as the umbrella)

**Compile**:
The last phase of Ingest: a write that reads one Span’s Body and creates or augments Pages. Any Source may augment the same Pages.
_Avoid_: ingest (as this phase alone), re-extract

**Revise**:
A write that edits existing Pages from human or dialogue judgment. It may create a Note; it creates a Topic or Table only when the user asks for that type by name. It does not reread the Source unless the user explicitly asks to recompile. Both Compile and Revise land on a draft until a human approves.
_Avoid_: re-ingest, fix (as a separate kind from Revise), lint --fix (implementation of some Revises)

**Recut**:
An edit to a Source’s Outline tree (merge/split/rename nodes). Merging nodes concatenates their Body files in order; Pins stay on the text. Not a Revise, not a re-extract, and not an edit to Body text. In 2a, Recut and Body edits are ordinary file edits on the current branch.
_Avoid_: restructure, resplit, outline revise, correct (as Recut)

**Void**:
Discard a node’s Body, or every Body of a Source, including its Pins. The next extract/structure rewrites only what was voided. Not a Recut and not a Revise.
_Avoid_: reset, delete Source, re-extract (as the discard itself)

## Reads

**Query**:
A read. It searches Pages first. It may open one Span to check a citation. It does not load a whole Outline.
_Avoid_: RAG, chat-over-pdf
