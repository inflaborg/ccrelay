# CCRelay Web UI

The dashboard shown in the CCRelay desktop app and VS Code extension. Built with React, TypeScript, Vite, Tailwind CSS, and shadcn/ui.

For what each tab does, see [Web UI Dashboard](../README.md#web-ui-dashboard). For layout and form rules, see [DESIGN.md](DESIGN.md).

## Run it locally

1. Start CCRelay (desktop app or VS Code extension) so the proxy is running on port 7575.
2. Copy the value of `server.apiBearerToken` from `~/.ccrelay/config.yaml`.
3. From this folder, run:

   ```bash
   npm install
   CCRELAY_DEV_API_BEARER="<management token>" npm run dev
   ```

4. Open the address Vite prints, followed by `/ccrelay/`.

The dev server forwards `/ccrelay/api`, `/openai`, and `/anthropic` to `http://127.0.0.1:7575`. Without the token, the management API returns 401.

## Commands

| Command          | What it does                   |
| ---------------- | ------------------------------ |
| `npm run dev`    | Start the dev server           |
| `npm run build`  | Type-check and build to `dist` |
| `npm run lint`   | Run ESLint                     |
| `npm run format` | Format with Prettier           |

## Folders

| Folder               | Contents                                          |
| -------------------- | ------------------------------------------------- |
| `src/features/`      | One folder per tab                                |
| `src/components/ui/` | shadcn/ui components. Add new ones with the CLI   |
| `src/api/`           | Calls to the management API                       |
| `src/i18n/`          | UI text in English, Chinese, Japanese, and Korean |

When you add UI text, add it to all four language files.
