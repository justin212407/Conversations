# Generated voice timing

Run the rendered benchmark with local disposable PostgreSQL and Redis fixtures.
From the repository root, after installing Chromium and its prerequisites, run:

```sh
pnpm services:build
pnpm --filter web exec tsx --test test/voice-benchmark.test.mjs
```

Set `TEST_DATABASE_URL` and `TEST_REDIS_URL` to the local fixture endpoints.
PostgreSQL needs permission to create disposable databases. For review media,
set `VOICE_BENCHMARK_MEDIA_DIR` to an empty temporary directory outside the
checkout.

The test reports elapsed milliseconds from actual Start and Stop clicks. It
measures Start to rendered Listening, sent `activity.end` to the first
successfully scheduled audio source, and Stop to enabled Start with no active
durable operation. `speechEndedAtMs` is relative to Start and stays available
if speech ended before a failed transcription. Unreached intervals appear as
`null`.

The local run uses a synthetic microphone and provider with the real browser,
API, PostgreSQL, worker, and realtime services. It checks two exact playback
acknowledgements and six completed messages across voice, reload, reopening,
and text continuation. Scheduled audio is a browser milestone. Hearing still
requires physical audio evidence.

For hosted comparison, record the exact backend and frontend revisions, the
cardless preview window, and these same three timing boundaries on each run.
Follow the [preview operating procedure](hosted-preview-operations.md). Retain
the timings reached when a sample fails. Use the transcription and commit spans
to attribute the reply delay. Keep report output to elapsed values, bounded
outcomes, and revision references. [Hosted failures #77](https://github.com/justin212407/Conversations/issues/77) · [Hosted latency #80](https://github.com/justin212407/Conversations/issues/80)
