# §3.7 — Text templates with {tokens}: use an own-property lookup
[date: 2026-09-18] [scope: PBI]

**Context**: A format-pane text box (title, subtitle, footer) accepts tokens such as `{total}` or `{top:2}`, replaced from a plain object map: `tokens[name] ? tokens[name](arg) : whole`.

**Problem**: AppSource reviewers "input bad data" into text settings. `{__proto__}` resolves to `Object.prototype`, which is truthy but not callable, so the render throws (`renderingFailed`, "could not render"). `{constructor}` or `{toString}` call built-ins and print `[object Object]`-style text.

**Root Cause**: bracket lookup on an object literal also finds inherited `Object.prototype` members.

**Solution**: check own properties only (or use a `Map`):
```typescript
template.replace(/\{(\w+)(?::(\d+))?\}/g, (whole, name: string, arg?: string) =>
    Object.prototype.hasOwnProperty.call(tokens, name) ? tokens[name](arg ? +arg : 2) : whole);
```
Unknown tokens stay as literal text.

**Impact**: removes a guaranteed reviewer crash path. Test with `{__proto__} {constructor} {toString} {hasOwnProperty}` in every templated text setting.
