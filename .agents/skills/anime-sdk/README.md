# anime-sdk Agent Skill

Extract the ZIP so `anime-sdk/SKILL.md` is inside your agent's skill directory. For a repository using Claude Code, place it at `.claude/skills/anime-sdk/`; for a repository using Codex, use `.agents/skills/anime-sdk/`. Other Agent Skills-compatible clients may use different directories or ZIP upload interfaces. Follow your agent's current installation instructions.

Example prompt: “Use the anime-sdk skill to integrate a minimal catalogue API into this existing project. Use built-in mapping and retry features, cache stable metadata, and verify Cloudflare Workers compatibility before choosing direct or hybrid deployment.”

Templates are optional and should be adapted to the existing project rather than copied indiscriminately. This ZIP is an agent skill, not a standalone deployed API or a copy of the npm package. It does not include dependencies or secrets.

Reviewed against official docs and repository source. Actual package installation, typecheck against the installed SDK, live upstream tests and Worker deployment are required in the target project. See `references/sources.md` for details.
