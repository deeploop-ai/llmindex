# Compile reads Body, not Source bytes

Compile reads the Body of an Outline node. The Source stays the immutable bytes; humans may edit Body to fix a bad pull (OCR, lost page breaks) without minting a new Source.

Pages still cite `source_id` + node. A body-edited flag records that the compiled text is not a verbatim slice of the bytes. Re-structure keeps Body Pins; Void drops them so extract can run again.

**Considered:** Compile always re-reads Source bytes (forbids transcript correction); treat an edited Body as a new Source (every proofread becomes a new book); call the artifact Extract (collides with the `extract` command).

Supersedes the filename `0002-compile-reads-extract.md` (same decision, renamed artifact).
