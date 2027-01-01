#!/usr/bin/env python3
"""
AsfiTelecom Autonomous Self-Improvement AI Agent
------------------------------------------------
100% free-tier friendly with multi-provider fallback:
  1. Google AI Studio (google-genai SDK)
  2. Groq (OpenAI-compatible REST endpoint)
  3. OpenRouter (OpenAI-compatible REST endpoint, :free models)
  4. Mistral (OpenAI-compatible REST endpoint)

Safety guarantees:
  - Strictly NEVER reads, modifies, or transmits secrets, .env files,
    firebase-applet-config.json, firestore.rules, or auth config.
  - Only modifies explicitly allowlisted frontend files (index.html and safe src/ files).
  - Writes structured logs to public/agent-logs.json and agent/logs.json.
"""

from __future__ import annotations

import json
import os
import re
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
AGENT_DIR = REPO_ROOT / "agent"
CONFIG_PATH = AGENT_DIR / "config.json"
INSTRUCTIONS_PATH = AGENT_DIR / "instructions.json"
STATE_PATH = AGENT_DIR / "state.json"
AGENT_LOGS_PATH = AGENT_DIR / "logs.json"
PUBLIC_LOGS_PATH = REPO_ROOT / "public" / "agent-logs.json"
LAST_PR_MD_PATH = AGENT_DIR / "last-pr.md"

MAX_LOG_ENTRIES = 100
DEFAULT_TIMEOUT = 60

# Hardcoded denylist — NEVER read, send, or modify these paths
DENY_NAMES = {
    ".env",
    ".env.local",
    ".env.production",
    ".env.development",
    ".env.example",
    "firebase-applet-config.json",
    "firebase-blueprint.json",
    "firestore.rules",
    "security_spec.md",
    "package-lock.json",
    "google-services.json",
}

DENY_PREFIXES = (
    ".git/",
    ".github/",
    "scripts/",
    "agent/",
    "public/agent-logs.json",
    "node_modules/",
    "dist/",
    "src/firebase.ts",
    "src/components/AgentConsole.tsx",
    "src/utils/agentApi.ts",
    "src/hooks/usePWAInstall.ts",
)

DENY_SUFFIXES = (".pem", ".key", ".p12", ".jks", ".keystore", ".crt")
ALLOWED_EXTENSIONS = {".html", ".ts", ".tsx", ".css"}
MAX_FILE_BYTES = 120_000

DEFAULT_CONFIG: dict[str, Any] = {
    "repo": "MrFay0/AsfiTelecom",
    "timeoutSeconds": 60,
    "maxLogEntries": 100,
    "providers": [
        {
            "id": "gemini",
            "label": "Google AI Studio (Gemini)",
            "envKey": "GEMINI_API_KEY",
            "models": ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
        },
        {
            "id": "groq",
            "label": "Groq",
            "envKey": "GROQ_API_KEY",
            "baseUrl": "https://api.groq.com/openai/v1",
            "models": ["openai/gpt-oss-120b", "qwen/qwen3-32b"],
        },
        {
            "id": "openrouter",
            "label": "OpenRouter",
            "envKey": "OPENROUTER_API_KEY",
            "baseUrl": "https://openrouter.ai/api/v1",
            "models": [
                "meta-llama/llama-3.3-70b-instruct:free",
                "qwen/qwen-2.5-coder-32b-instruct:free",
            ],
        },
        {
            "id": "mistral",
            "label": "Mistral",
            "envKey": "MISTRAL_API_KEY",
            "baseUrl": "https://api.mistral.ai/v1",
            "models": ["mistral-small-latest", "codestral-latest"],
        },
    ],
}

SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z_\-]{25,}"),
    re.compile(r"sk-[0-9A-Za-z_\-]{20,}"),
    re.compile(r"ghp_[0-9A-Za-z]{20,}"),
    re.compile(r"gsk_[0-9A-Za-z]{20,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[warn] Failed to parse {path}: {exc}")
        return default


def save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def is_safe_repo_path(rel_path: str) -> bool:
    """Strictly verify target file is allowlisted and stays within REPO_ROOT."""
    clean = rel_path.replace("\\", "/").lstrip("./").strip()
    if not clean or ".." in clean.split("/"):
        return False
    name = Path(clean).name
    if name in DENY_NAMES or name.startswith(".env"):
        return False
    if any(clean.startswith(prefix) for prefix in DENY_PREFIXES):
        return False
    if any(clean.endswith(suffix) for suffix in DENY_SUFFIXES):
        return False

    if clean != "index.html" and not clean.startswith("src/"):
        return False
    if Path(clean).suffix not in ALLOWED_EXTENSIONS:
        return False

    resolved = (REPO_ROOT / clean).resolve()
    try:
        resolved.relative_to(REPO_ROOT.resolve())
    except ValueError:
        return False
    return True


def list_safe_target_files() -> list[str]:
    """Return sorted list of safe auditable frontend files."""
    candidates: list[str] = []
    if is_safe_repo_path("index.html") and (REPO_ROOT / "index.html").exists():
        candidates.append("index.html")

    src_dir = REPO_ROOT / "src"
    if src_dir.exists():
        for file_path in sorted(src_dir.rglob("*")):
            if not file_path.is_file():
                continue
            rel = file_path.relative_to(REPO_ROOT).as_posix()
            if not is_safe_repo_path(rel):
                continue
            if file_path.stat().st_size > MAX_FILE_BYTES:
                continue
            candidates.append(rel)
    return candidates


def contains_secret_like_string(content: str) -> bool:
    return any(pattern.search(content) for pattern in SECRET_PATTERNS)


def strip_markdown_fences(text: str) -> str:
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", stripped)
        stripped = re.sub(r"\s*```$", "", stripped)
    return stripped.strip()


def extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = strip_markdown_fences(raw_text)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("AI response did not contain a valid JSON object.")


def call_gemini(api_key: str, model: str, prompt: str, timeout: int) -> str:
    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=timeout * 1000),
    )
    response = client.models.generate_content(
        model=model,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.25,
            response_mime_type="application/json",
        ),
    )
    text = getattr(response, "text", None) or ""
    if not text.strip():
        raise RuntimeError("Empty response from Gemini.")
    return text


def call_openai_compatible(
    base_url: str,
    api_key: str,
    model: str,
    prompt: str,
    timeout: int,
    provider_id: str,
) -> str:
    import requests

    url = base_url.rstrip("/") + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if provider_id == "openrouter":
        headers["HTTP-Referer"] = "https://github.com/MrFay0/AsfiTelecom"
        headers["X-Title"] = "AsfiTelecom AI Upgrade Agent"

    payload = {
        "model": model,
        "temperature": 0.25,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are a careful senior frontend engineer improving the AsfiTelecom "
                    "Vite + React + TypeScript + Tailwind + PWA e-commerce app. "
                    "Always respond with a single strict JSON object only."
                ),
            },
            {"role": "user", "content": prompt},
        ],
    }

    resp = requests.post(url, headers=headers, json=payload, timeout=timeout)
    if resp.status_code == 429:
        raise RuntimeError(f"Rate limit (HTTP 429) from {provider_id}/{model}")
    if resp.status_code >= 400:
        snippet = resp.text[:240].replace("\n", " ")
        raise RuntimeError(f"HTTP {resp.status_code} from {provider_id}/{model}: {snippet}")

    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError(f"No choices returned from {provider_id}/{model}")
    content = (choices[0].get("message") or {}).get("content") or ""
    if not content.strip():
        raise RuntimeError(f"Empty message content from {provider_id}/{model}")
    return content


def call_ai_with_fallback(
    prompt: str,
    config: dict[str, Any] | None = None,
) -> tuple[str, str, str, list[str]]:
    """
    Calls configured AI providers in priority order, gracefully skipping missing keys
    and falling back on HTTP 429, timeouts, or errors.

    Returns: (response_text, provider_id, model_name, attempts_log)
    """
    cfg = config or load_json(CONFIG_PATH, DEFAULT_CONFIG)
    timeout = int(cfg.get("timeoutSeconds", DEFAULT_TIMEOUT))
    providers = cfg.get("providers") or DEFAULT_CONFIG["providers"]
    attempts: list[str] = []

    for provider in providers:
        provider_id = str(provider.get("id", "")).strip()
        env_key = str(provider.get("envKey", "")).strip()
        models = provider.get("models") or []
        base_url = str(provider.get("baseUrl", "")).strip()

        api_key = os.environ.get(env_key, "").strip()
        if not api_key:
            attempts.append(f"{provider_id}: skipped (no {env_key})")
            print(f"[skip] {provider_id}: {env_key} is not set.")
            continue

        for model in models:
            model_name = str(model).strip()
            if not model_name:
                continue
            try:
                print(f"[try] {provider_id}/{model_name} ...")
                if provider_id == "gemini":
                    text = call_gemini(api_key, model_name, prompt, timeout)
                else:
                    if not base_url:
                        raise RuntimeError(f"Missing baseUrl for provider {provider_id}")
                    text = call_openai_compatible(base_url, api_key, model_name, prompt, timeout, provider_id)
                attempts.append(f"{provider_id}/{model_name}: ok")
                print(f"[ok] {provider_id}/{model_name} responded.")
                return text, provider_id, model_name, attempts
            except Exception as exc:
                msg = f"{provider_id}/{model_name}: failed ({str(exc)[:140]})"
                attempts.append(msg)
                print(f"[fallback] {msg}")

    raise RuntimeError(
        "All configured AI providers failed or had no API keys set. Attempts: "
        + " | ".join(attempts)
    )


def fetch_optional_firestore_instructions() -> list[dict[str, Any]]:
    """
    Optional hook: reads pending instructions from Firestore ONLY if explicit
    bearer token + project/db env vars are configured. Never fails the run.
    """
    project_id = os.environ.get("FIREBASE_PROJECT_ID", "").strip()
    db_id = os.environ.get("FIRESTORE_DATABASE_ID", "").strip()
    bearer = os.environ.get("FIRESTORE_BEARER_TOKEN", "").strip()
    if not (project_id and db_id and bearer):
        return []

    url = (
        f"https://firestore.googleapis.com/v1/projects/{project_id}"
        f"/databases/{db_id}/documents/agent_instructions?pageSize=20"
    )
    try:
        import requests

        resp = requests.get(
            url,
            headers={"Authorization": f"Bearer {bearer}"},
            timeout=15,
        )
        if resp.status_code != 200:
            print(f"[info] Firestore instruction sync skipped (HTTP {resp.status_code}).")
            return []
        docs = resp.json().get("documents") or []
        results: list[dict[str, Any]] = []
        for doc in docs:
            fields = doc.get("fields") or {}
            status = fields.get("status", {}).get("stringValue", "")
            if status != "pending":
                continue
            results.append(
                {
                    "id": doc.get("name", "").split("/")[-1],
                    "title": fields.get("title", {}).get("stringValue", "Queued task"),
                    "instruction": fields.get("instruction", {}).get("stringValue", ""),
                    "targetFile": fields.get("targetFile", {}).get("stringValue", ""),
                    "priority": fields.get("priority", {}).get("stringValue", "medium"),
                    "status": "pending",
                    "source": "firestore",
                }
            )
        return results
    except Exception as exc:
        print(f"[info] Firestore instruction sync skipped: {exc}")
        return []


def select_pending_instruction(instructions: list[dict[str, Any]]) -> dict[str, Any] | None:
    priority_rank = {"high": 0, "medium": 1, "low": 2}
    pending = [
        item for item in instructions
        if isinstance(item, dict) and item.get("status") == "pending" and str(item.get("instruction", "")).strip()
    ]
    if not pending:
        return None
    pending.sort(
        key=lambda item: (
            priority_rank.get(str(item.get("priority", "medium")).lower(), 1),
            str(item.get("createdAt", "")),
        )
    )
    return pending[0]


def pick_next_audit_file(safe_files: list[str], state: dict[str, Any]) -> str:
    explicit = os.environ.get("AGENT_TARGET_FILE", "").strip()
    if explicit and is_safe_repo_path(explicit) and (REPO_ROOT / explicit).exists():
        return explicit

    if not safe_files:
        raise RuntimeError("No eligible safe files found to audit.")

    cursor = int(state.get("auditCursor", 0)) % len(safe_files)
    chosen = safe_files[cursor]
    state["auditCursor"] = (cursor + 1) % len(safe_files)
    return chosen


def build_prompt(
    mode: str,
    target_file: str,
    file_content: str,
    instruction: dict[str, Any] | None,
) -> str:
    task_section = (
        f"TASK (Owner Instruction — Priority: {instruction.get('priority', 'medium')}):\n"
        f"Title: {instruction.get('title', 'Upgrade task')}\n"
        f"Instruction: {instruction.get('instruction', '')}\n"
        if mode == "instruction" and instruction
        else (
            "TASK (Autonomous Daily Self-Audit):\n"
            "Audit this file for ONE high-impact, safe, concrete improvement across:\n"
            "- UI/UX polish, mobile responsiveness, and visual hierarchy\n"
            "- SEO meta tags, Open Graph tags, and structured data (if index.html)\n"
            "- Accessibility (ARIA labels, contrast, keyboard navigation, alt tags)\n"
            "- Performance and clean TypeScript code\n"
            "Do NOT refactor unrelated sections, change business logic, break Firebase queries, "
            "or remove existing features/bilingual EN/BN support."
        )
    )

    return f"""{task_section}

TARGET FILE: {target_file}

STRICT RULES:
1. Keep TypeScript strict-mode clean (no implicit any, no unused imports or variables).
2. Preserve all existing exports, props, routes, Firebase integrations, and EN/BN translations.
3. Never introduce hardcoded API keys, secrets, external scripts, or unsafe HTML sinks.
4. Match AsfiTelecom's existing Navy (#0B1F3A) & Gold (#EAB308) Tailwind v4 design system.
5. If the file is already optimal and no safe meaningful change is warranted, return "shouldModify": false.
6. Otherwise return the COMPLETE updated file content (never partial snippets or placeholders).

RESPOND ONLY WITH THIS EXACT JSON SHAPE:
{{
  "shouldModify": true,
  "summary": "Short plain-English summary of the improvement (max 140 chars)",
  "reasoning": "Concise explanation of why this improves AsfiTelecom (max 280 chars)",
  "updatedContent": "<complete updated file text>"
}}

CURRENT CONTENT OF {target_file}:
<<<FILE_START>>>
{file_content}
<<<FILE_END>>>
"""


def choose_file_for_instruction(
    instruction: dict[str, Any],
    safe_files: list[str],
    config: dict[str, Any],
) -> str:
    explicit = str(instruction.get("targetFile", "")).strip()
    if explicit and is_safe_repo_path(explicit) and (REPO_ROOT / explicit).exists():
        return explicit

    file_list = "\n".join(f"- {p}" for p in safe_files[:80])
    prompt = f"""Pick the single best file from the allowlist below to fulfill this AsfiTelecom upgrade instruction.

INSTRUCTION:
Title: {instruction.get('title', '')}
Details: {instruction.get('instruction', '')}

ALLOWED FILES:
{file_list}

Respond ONLY with JSON:
{{"targetFile": "exact/path/from/list"}}
"""
    raw, _, _, _ = call_ai_with_fallback(prompt, config)
    parsed = extract_json_object(raw)
    chosen = str(parsed.get("targetFile", "")).strip()
    if is_safe_repo_path(chosen) and (REPO_ROOT / chosen).exists():
        return chosen
    return "index.html" if "index.html" in safe_files else safe_files[0]


def append_log(entry: dict[str, Any], max_entries: int) -> None:
    for path in (AGENT_LOGS_PATH, PUBLIC_LOGS_PATH):
        existing = load_json(path, [])
        if not isinstance(existing, list):
            existing = []
        updated = [entry] + existing
        save_json(path, updated[:max_entries])


def write_pr_summary(entry: dict[str, Any]) -> None:
    attempts_md = "\n".join(f"- {a}" for a in entry.get("attempts", []))
    body = f"""## Autonomous AI Upgrade Summary

- **Mode:** `{entry.get('mode', 'audit')}`
- **Status:** `{entry.get('status', 'info')}`
- **Provider / Model:** `{entry.get('provider', 'none')}` / `{entry.get('model', 'none')}`
- **File Changed:** `{entry.get('fileChanged') or 'None'}`
- **Timestamp:** `{entry.get('timestamp', utc_now_iso())}`

### What Changed
{entry.get('summary', 'No summary provided.')}

### Reasoning
{entry.get('reasoning', 'N/A')}

### Provider Fallback Trace
{attempts_md or '- No provider calls logged.'}

---
*Opened automatically by `scripts/ai_agent.py` via GitHub Actions. Review the diff before merging to `main`.*
"""
    LAST_PR_MD_PATH.parent.mkdir(parents=True, exist_ok=True)
    LAST_PR_MD_PATH.write_text(body, encoding="utf-8")


def main() -> int:
    config = load_json(CONFIG_PATH, DEFAULT_CONFIG)
    max_entries = int(config.get("maxLogEntries", MAX_LOG_ENTRIES))
    safe_files = list_safe_target_files()
    state = load_json(STATE_PATH, {"auditCursor": 0})
    instructions = load_json(INSTRUCTIONS_PATH, [])
    if not isinstance(instructions, list):
        instructions = []

    requested_mode = os.environ.get("AGENT_MODE", "auto").strip().lower()
    firestore_pending = fetch_optional_firestore_instructions()
    all_pending_source = instructions if requested_mode != "audit" else []

    active_instruction: dict[str, Any] | None = None
    if requested_mode != "audit":
        active_instruction = select_pending_instruction(all_pending_source)
        if not active_instruction and firestore_pending:
            active_instruction = select_pending_instruction(firestore_pending)

    mode = "instruction" if active_instruction else "audit"
    timestamp = utc_now_iso()

    # Check whether any provider API key is available before making calls
    providers = config.get("providers") or DEFAULT_CONFIG["providers"]
    has_any_key = any(bool(os.environ.get(str(p.get("envKey", "")), "").strip()) for p in providers)
    if not has_any_key:
        entry = {
            "id": f"log-{uuid.uuid4().hex[:10]}",
            "timestamp": timestamp,
            "status": "skipped",
            "mode": mode,
            "provider": "none",
            "model": "none",
            "fileChanged": "",
            "summary": "Skipped run because no AI provider API key secret is configured yet.",
            "reasoning": "Add GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or MISTRAL_API_KEY in GitHub repository Secrets.",
            "instructionId": active_instruction.get("id", "") if active_instruction else "",
            "attempts": ["No provider API keys found in environment."],
        }
        append_log(entry, max_entries)
        write_pr_summary(entry)
        print("[skip] No AI provider API keys set in environment. Logged gracefully.")
        return 0

    try:
        if mode == "instruction" and active_instruction:
            target_file = choose_file_for_instruction(active_instruction, safe_files, config)
        else:
            target_file = pick_next_audit_file(safe_files, state)

        if not is_safe_repo_path(target_file):
            raise ValueError(f"Blocked unsafe target file path: {target_file}")

        abs_target = REPO_ROOT / target_file
        original_content = abs_target.read_text(encoding="utf-8")

        prompt = build_prompt(mode, target_file, original_content, active_instruction)
        raw_response, provider_id, model_name, attempts = call_ai_with_fallback(prompt, config)
        parsed = extract_json_object(raw_response)

        should_modify = bool(parsed.get("shouldModify", False))
        summary = str(parsed.get("summary", "Reviewed file")).strip()[:200]
        reasoning = str(parsed.get("reasoning", "")).strip()[:400]
        updated_content = str(parsed.get("updatedContent", ""))

        if should_modify and updated_content.strip():
            updated_clean = updated_content if updated_content.endswith("\n") else updated_content + "\n"
            if contains_secret_like_string(updated_clean):
                raise ValueError("Rejected AI output containing a secret-like token pattern.")
            if mode == "audit" and len(updated_clean) < len(original_content) * 0.5:
                raise ValueError("Rejected AI output because it shrank the file by more than 50% during self-audit.")
            if updated_clean != original_content:
                abs_target.write_text(updated_clean, encoding="utf-8")
                status = "success"
                changed_file = target_file
            else:
                status = "skipped"
                changed_file = ""
                summary = summary or f"No changes required for {target_file}."
        else:
            status = "skipped"
            changed_file = ""

        # Mark local instruction completed if we executed one from agent/instructions.json
        if mode == "instruction" and active_instruction and active_instruction.get("source") != "firestore":
            for item in instructions:
                if item.get("id") == active_instruction.get("id"):
                    item["status"] = "completed"
                    item["completedAt"] = timestamp
                    item["summary"] = summary
                    item["fileChanged"] = changed_file or target_file
                    item["provider"] = provider_id
                    item["model"] = model_name
                    break
            save_json(INSTRUCTIONS_PATH, instructions)

        state["lastRunAt"] = timestamp
        state["lastProvider"] = provider_id
        state["lastModel"] = model_name
        state["lastFile"] = target_file
        save_json(STATE_PATH, state)

        entry = {
            "id": f"log-{uuid.uuid4().hex[:10]}",
            "timestamp": timestamp,
            "status": status,
            "mode": mode,
            "provider": provider_id,
            "model": model_name,
            "fileChanged": changed_file,
            "summary": summary,
            "reasoning": reasoning,
            "instructionId": active_instruction.get("id", "") if active_instruction else "",
            "attempts": attempts,
        }
        append_log(entry, max_entries)
        write_pr_summary(entry)
        print(f"[done] status={status} file={changed_file or 'none'} provider={provider_id}/{model_name}")
        return 0

    except Exception as exc:
        entry = {
            "id": f"log-{uuid.uuid4().hex[:10]}",
            "timestamp": timestamp,
            "status": "error",
            "mode": mode,
            "provider": "fallback-exhausted",
            "model": "none",
            "fileChanged": "",
            "summary": f"Agent run failed: {str(exc)[:180]}",
            "reasoning": "Automatic fallback exhausted or output validation rejected the proposed edit.",
            "instructionId": active_instruction.get("id", "") if active_instruction else "",
            "attempts": [str(exc)[:240]],
        }
        append_log(entry, max_entries)
        write_pr_summary(entry)
        print(f"[error] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
