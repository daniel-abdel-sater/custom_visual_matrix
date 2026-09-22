# §P40 — A test double must fail where the platform fails
[date: 2026-09-22] [scope: PBI]

**Context**: Ranked Bar Card is tested in Node against a small fake DOM (elements, classes, styles, simple selectors), which lets the real renderer run headlessly against a real dataView. A new feature drew a badge with `node.classList.add(shape === "square" ? "rb-badge rb-sq" : "rb-badge")`.

**Problem**: 47 assertions passed, including one that checked the element carried **both** classes. In Power BI the visual refused to render: *"Failed to execute 'add' on 'DOMTokenList': The token provided ('rb-badge rb-sq') contains HTML space characters, which are not valid in tokens."*

**Root Cause**: `classList.add()` takes **one token per argument** — a string with a space in it throws `InvalidCharacterError`. The fake `add()` was more forgiving: it stored the whole string and its `contains()` split the className on whitespace, so the bad token looked correct from every angle a test could see. The double was more permissive than the platform, so it certified a crash.

**Solution**:
```js
add(...names) {
    // The real DOMTokenList throws on a token with whitespace in it; so does this one, or bugs hide here.
    for (const n of names) if (/\s/.test(n)) throw new Error(`InvalidCharacterError: token '${n}' contains whitespace`);
    ...
}
```
and in the renderer, one call per token: `node.classList.add("rb-badge"); if (square) node.classList.add("rb-sq");`

**Impact**: Whenever a fake stands in for a browser API, copy its *rejections*, not just its behaviour — `classList.add` (whitespace, empty string), `setAttribute` (invalid names), `style.setProperty` (a value the browser drops). A double that never throws turns a green suite into false confidence, which is worse than no suite. When a bug does reach the product, fix the double in the same commit as the code, then prove the double now catches it — one throwaway run against the old call is enough.
