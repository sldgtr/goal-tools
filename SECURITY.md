# Security

Report vulnerabilities privately through [GitHub Security Advisories](https://github.com/sldgtr/goal-tools/security/advisories/new). Include the version, OS, host and a minimal reproduction with synthetic data. Withhold credentials, transcripts and workspace state.

Use setup only in trusted directories. Inspect the preview, existing settings and generated commands before enabling hooks. Keep .goal-tools/, *.bak and *.goal-tools-install private. State, backups and injected checkpoint context may contain sensitive data.

Verification executes a shell command in the workspace with your permissions. Only configure it for trusted code. A timeout targets the direct shell and cannot guarantee cleanup of detached descendants. A digest checks command identity, not the contents of a script. Local writers can replace goals or state. Budget limits cannot interrupt a running tool or enforce a monetary cap.
