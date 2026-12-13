import assert from "node:assert/strict"
import { test } from "node:test"
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server"
import { config } from "../middleware"

const matches = (path: string) =>
  unstable_doesMiddlewareMatch({
    config,
    nextConfig: {},
    url: "https://fixture.vercel.app" + path,
  })

test("Clerk proxy namespace reaches middleware even for static-looking assets", () => {
  for (const path of [
    "/__clerk",
    "/__clerk/",
    "/__clerk/v1/client",
    "/__clerk/npm/@clerk/clerk-js@latest/dist/clerk.browser.js",
    "/__clerk/npm/@clerk/clerk-js@latest/dist/clerk.browser.js?version=fixture",
    "/__clerk/assets/style.css",
    "/__clerk/assets/favicon.ico",
  ])
    assert.equal(matches(path), true, path)
})

test("proxy matching does not broaden unrelated static prefixes", () => {
  for (const path of [
    "/__clerk-other/clerk.browser.js",
    "/__clerked/clerk.browser.js",
    "/__clerk.js",
    "/assets/application.js",
    "/assets/application.css",
    "/_next/static/chunks/application.js",
  ])
    assert.equal(matches(path), false, path)
})

test("existing application, auth and API paths continue entering middleware", () => {
  for (const path of [
    "/",
    "/conversations",
    "/conversations/fixture",
    "/sign-in",
    "/sign-up",
    "/sign-out",
    "/api/fixture",
    "/trpc/fixture",
    "/api/fixture.js",
  ])
    assert.equal(matches(path), true, path)
})
