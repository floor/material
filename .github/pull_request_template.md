<!-- Every section below is required. Keep the prompts short and replace them. -->

## Testing

The command you ran, and the last line it printed.

```
$ bun test test/components/button.test.ts
 112 pass, 0 fail
```

## Outside report (if fixing an outside bug)

Remove this section if the pull request is not fixing an outside bug report.

- Issue: `Fixes #N`
- Failing test or browser check (red on base before the fix, green at head after): command and last line of output before and after.
- Reporter credit: `@handle` credited in the pull request body, plus `Co-authored-by:` trailer on the fix commit if the reporter sent code.

## Risk

What could break, and for whom: the public API, the rendered DOM, the packed CSS or a theme a
consumer could feel. For a docs-only change, say so.

## How to revert

The exact steps to undo this change, and what to re-run after: `git revert <sha>`, or the files to
restore and the checks to repeat.
