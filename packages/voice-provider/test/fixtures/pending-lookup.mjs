// Deliberately never answers one bounded native lookup, for ownership testing.
import process from "node:process"
import { setInterval } from "node:timers"
process.on("message", () => {})
process.on("SIGTERM", () => {})
setInterval(() => {}, 1000)
