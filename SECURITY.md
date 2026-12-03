# Security Policy

`material` implements Material Design 3 (independent implementation, not affiliated with Google).

## Supported versions

Security fixes go to the **`3.17` line** (`3.17.0-next.*` preview today; once `3.17.0` ships, `material` runs one line on `latest`). Earlier lines do not receive security backports; upgrade to the `3.17` line.

| Version | Supported |
| --- | --- |
| `3.17.x` (`3.17.0-next.*` preview now; `latest` once `3.17.0` ships) | Yes |
| `3.16.x` (currently `3.16.19` on `latest`) | No — upgrade to `3.17` |
| `< 3.16.0` (including `1.x` `legacy`) | No — upgrade to `3.17` |

## Reporting a vulnerability

Please do not report security vulnerabilities in public GitHub issues, pull requests, or [Discussions](https://github.com/floor/material/discussions) (use Discussions **Q&A** for general usage questions, never for security reports).

Report them privately through GitHub Security Advisories:

- https://github.com/floor/material/security/advisories/new

Include as much of the following as you can:

- The affected `material` version and entrypoint (for example `material`, `material/elements`, `material/react`, or `material/ssr`).
- A minimal reproduction (HTML, JavaScript, or a failing test).
- A short description of the security impact and any suggested fix.

## Response timeline

Security reports follow this timeline (separate from general issue maintenance):

- **Acknowledgement:** within **3 business days**.
- **Initial assessment:** within **7 business days**.
- **Fix and disclosure:** timelines depend on severity and complexity. We aim to ship a patched release to npm and publish the GitHub Security Advisory together once a fix is verified.

## Scope

In scope:

- The `material` npm package, including DOM and HTML handling, `configureHTML` and Trusted Types policy bypasses, unsafe handling of documented text inputs, server-side rendering (`material/ssr`), and the shipped JavaScript and CSS.

Out of scope:

- Documented use of unsanitized HTML markup options without a configured `configureHTML` policy (policy bypasses and unsafe handling of documented text options remain in scope and reportable).
- Issues in user-installed peer dependencies (React, Vue, Svelte, Solid) or browser engines, unless triggered by unsafe handling in `material` itself.

## Disclosure

We follow coordinated disclosure through GitHub Security Advisories. If you would like credit in the published advisory and release notes, let us know in the report.
