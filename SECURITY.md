# Security and privacy

Found a problem? [Open a private report](https://github.com/Pradyuman-aviator/Sylvie/security/advisories/new). Use made-up data and leave out keys, recordings and personal screenshots.

## What leaves your computer

| Part | What it sends |
| --- | --- |
| Speech recognition and her voice | Nothing. Both run here. Their files are downloaded once from GitHub and Hugging Face and checked against known SHA-256 values. |
| Ollama, the AI she starts with | Your words and, for tasks on the screen, a screenshot go to Ollama on this computer. |
| Job commands | Requests go to the Job Agent on `localhost`. A sentence no rule knows goes to Ollama on this computer, without anything from the Job Agent. |
| An online AI, only if you choose one | Your words, recent conversation and screenshots go to that service. |

## What is stored

- The Job Agent session, encrypted with Electron’s `safeStorage`. Your password is used once and never stored.
- Your settings, and keys for an online AI if you add one, encrypted the same way.

## Before you let her act

She clicks and types with your permissions, and a model can misread a request or a page. She asks before steps such as paying or deleting, and refuses Send, Submit and CAPTCHAs she recognizes. She can’t recognize every one. Watch the screen, and say “Stop” or press Escape to end it.

The checks behind this come from [Opensky](https://github.com/saadkamal/opensky), which Sylvie is built on.
