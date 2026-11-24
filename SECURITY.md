# Security

## Reporting a vulnerability

Do not post tokens, profile cookies, personal exports, private source data or
working exploit details in public issues. Once the repository is hosted on
GitHub, use its **Security → Report a vulnerability** option if private reporting
has been enabled. Otherwise contact the repository owner through a private
channel before sharing sensitive details. No security email or response-time
guarantee is configured in this repository.

Provide the affected revision, a short description, impact and minimal
reproduction using synthetic data. Include logs only after removing private data.

## Deployment boundary

This is a persistent Node/Python application with local SQLite files. Protected
source operations and shared edits require direct loopback access or explicit
token mode. Those controls do not provide general account sign-in or make Browse
private. Use host-level access controls for a private deployment and HTTPS for
remote access. Follow [configuration](docs/CONFIGURATION.md) and
[deployment](docs/RELEASE.md).

Keep environment files, tokens, profile cookies, user databases, exports, captures
and downloaded runtime assets out of Git. Do not set operation tokens in
`NEXT_PUBLIC_*` variables. Shared listing references may contain the selected
custom reference snapshot; the rest of the user's library remains profile-scoped.

## Dependency and exposure review

Keep application/runtime dependencies supported and review advisories before
public exposure. Local checks cover behavior and source hygiene; they are not a
vulnerability assessment. No GitHub Actions workflows are enabled. There is no
maintained backport policy for older revisions.

If a credential is committed, rotate it first. Removing the file or adding an
ignore rule does not erase history. Any history rewrite must be separately
authorized and coordinated with other clones.
