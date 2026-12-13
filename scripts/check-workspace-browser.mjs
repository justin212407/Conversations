import process from "node:process"
import { pathToFileURL } from "node:url"
import { runRegression } from "./regression/runner.mjs"
import { prepare } from "./regression/compose.mjs"

export async function main(args = process.argv.slice(2)) {
  let verifier
  const splitListeners = args.includes("--split-listeners")
  const verificationArgs = args.filter(
    (_, index) => index !== args.indexOf("--split-listeners")
  )
  return runRegression(
    verificationArgs,
    async () => {
      const { assertBrowserEnvironment } =
        await import("./regression/browser.mjs")
      assertBrowserEnvironment()
      verifier = await import("./regression/workspace-browser.mjs")
      return verifier.verifyWorkspaceBrowser
    },
    {
      timeoutMs: args.some(
        (value) =>
          value.startsWith("--fault=browser-") ||
          value.startsWith("--fault=fixture-")
      )
        ? 5 * 60 * 1000
        : 25 * 60 * 1000,
      prepareRun: () => prepare({ browser: true, splitListeners }),
      beforeStart: (owned, context) =>
        verifier.prepareWorkspaceBrowser(owned, context),
      faults: [
        "browser-after-launch",
        "browser-deadline",
        "browser-sigint",
        "browser-sigterm",
        "fixture-after-bundle",
        "fixture-deadline",
        "fixture-sigint",
        "fixture-sigterm",
      ],
    }
  )
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main()
