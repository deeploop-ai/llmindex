# Content-addressed Source identity

A Source is identified by the hash of its bytes, not by a filesystem path or URL. The same bytes seen from two locators are one Source; new bytes at the same locator are a new Source.

Today `sourceManifestId(uri, hash)` treats the locator as identity, so the same PDF ingested from two paths becomes two sources and a second edition silently upserts the first. CAS plus a locator list is the reversible record of “where we saw these bytes”; changing our minds later would rewrite every `sources[]` citation and the manifest.

**Considered:** keep path/URL as identity (status quo); give each work a lineage id with versions. Both make “the same evidence” a second concept beside the file the user pointed at.
