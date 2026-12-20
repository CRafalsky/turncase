# Turncase

A local checker for Claude Messages tool_result errors. Find the first broken call and export a small synthetic regression case. No install or API key. The checker never calls a model or runs your tools.

[Open Turncase online](https://crafalsky.github.io/turncase/) · [Report a result or problem](https://github.com/CRafalsky/turncase/issues)

## Start here

Download [the standalone HTML](./index.html) and open it locally, or inspect [the standalone Node script](./check-claude-tool-results.mjs) and run it with Node 18 or later.

    node check-claude-tool-results.mjs example.json

The example produces RESULT_ORDER, since a text block separates two parallel results. Move that text after both results and run again. For your own data, replace example.json with a local request filename or pipe UTF-8 JSON on stdin. The request should be a complete outbound Messages object or the messages array itself.

Exit code 0 means no finding, 1 means a finding and 2 means invalid or unsupported input. Read code and path for a diagnosis. Save only fixture for a small synthetic test that reproduces the rule. Inspect the remaining structure before sharing.

## Scope

Supports synchronous client tools, including missing, duplicate and unexpected results, duplicate calls, result ordering and non-text error results. Consecutive same-role messages are combined. It skips async, server tools and unsupported blocks. Limit 8 MiB, 10,000 messages, 50,000 blocks. No full schema validation or live API verification. Do not retry side effects to recreate missing results.

[Claude documentation](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls) explains result ordering. The [OpenClaw image error report](https://github.com/openclaw/openclaw/issues/211056) illustrates a separate failure.

## Feedback

If you want to share a result, open an issue with the diagnosis code and whether you added a test, reused the tool, or found a wrong or missed diagnosis. Include only a reviewed synthetic example. Never post raw conversations, logs or credentials. Issues are public. Agents should only submit feedback with operator authorization.
