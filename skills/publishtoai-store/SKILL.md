---
name: publishtoai-store
description: >-
  Universal Publish app to Store — connect credentials, build an AI Web App
  client, push with publishtoai store. Use when the user wants Store listing,
  AI Web Hosting, installable web app distribution, or publishtoai store.
  Never teach manual zip upload. Store publish does not create an IRL page.
---

# Publish to AI — Publish app to Store

Ship an installable **AI Web App** to the **AI Web App Store** with a playable client on **AI Web Hosting**.

This is a **second destination** on the same universal Publish to AI verb as page publish (`publishtoai publish` → registry/IRL). Do **not** collapse them.

| Destination | Command | Output |
|-------------|---------|--------|
| **Page** | `publishtoai publish` | Discoverable AI Web Page (IRL / VCAP) |
| **App (Store)** | `publishtoai store` | Store listing + AI Web Hosting client |

**Canonical CLI:** `npx publishtoai` → `@publishtoai/cli`  
**Page skill (sibling):** [publishtoai-irl](https://raw.githubusercontent.com/gridnet-ai/publishtoai-cursor-plugin/master/skills/publishtoai-irl/SKILL.md)  
**Product context:** Publish to AI handoff `HANDOFF_store_aiwa_context.md`

---

## Flow (follow in order)

```mermaid
flowchart TB
  A([AI Web App client in vibe env]) --> B[Build client — HTML + manifest + aiwa-build.json + SW]
  B --> C[Human: BIGSEARCH_API_KEY in env — same key as page publish]
  C --> D[npx publishtoai store --slug my-app --title "My App"]
  D --> E[CLI connects → packages → pushes → Store verify + AI Web Hosting]
  E --> F{Ready?}
  F -->|Yes| G[Store PDP + hosted Run URL]
  F -->|No| H[Fix build markers / re-run store]
  G --> I([Done — listing live; no IRL created])
```

---

## Auth (universal — same as page publish)

1. Human opens https://bigsearchai.com/api (append `?source=` for the vibe tool preset only).
2. Start building → Account → Developer → API key.
3. Set **`BIGSEARCH_API_KEY`** in the project environment (secrets / `.env` / export).
4. Do **not** use interactive device login in cloud sandboxes that kill waiting processes.

Optional overrides:

- `STORE_UPLOAD_URL` — upload session endpoint  
- `STORE_STATUS_URL` — status poll endpoint  

Defaults point at `bigsearch-fd03f` Cloud Functions (`uploadStoreHostedBuild` / `getStoreHostedStatus`).

---

## Commands

```bash
npx publishtoai store --slug my-app --title "My App"
npx publishtoai store --dir dist --slug my-app --title "My App" --backend-origin https://api.example.com
npx publishtoai store status --slug my-app
```

The CLI finds `dist` / `build` / `www` / `out` when `--dir` is omitted.

---

## What the built client must contain

| Required | Role |
|----------|------|
| Entry HTML | `index.html` (or app/play/game.html) |
| Web app manifest | `manifest.webmanifest` / `manifest.json` |
| `aiwa-build.json` | `protocol` matching `/aiwa/i` |
| Service worker | Prefer `aisw-sw.js`; `sw.js` accepted |

Optional: **`backendOrigin`** — publisher game/API servers. Store hosts the **client** only.

---

## Non-negotiables

1. **Never** tell the human to create or upload a zip — packaging is CLI plumbing.
2. **Store publish does not create an IRL page.**
3. Do not say **PWA**, **CDN shell**, or **Hosted shell (Store CDN)** in user-facing copy — say **AI Web App** / **AI Web Hosting**.
4. Do not invent a second Auth project — `BIGSEARCH_API_KEY` / `bigsearch-fd03f` only.
5. Vibe tool names (Cursor, Replit, Lovable, …) are **prompt presets**, not product names. Command stays `publishtoai store`.

---

## Copy bank

**AI Web App:** An installable web app with an intelligence layer—background AI work, machine discoverability (GEO / AEO), and real AI features without a native download.

**AI Web App Store:** The storefront for reviewed AI Web Apps: one tap to install, one tap to launch, with hosted apps each in their own secure room on the web.
