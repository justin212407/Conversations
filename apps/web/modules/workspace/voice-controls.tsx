"use client"

import { MicIcon, SquareIcon, RefreshCwIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import type { WorkspaceState, WorkspaceStore } from "./model"
import { voiceBusy } from "./voice/controller"

const labels = {
  idle: "Voice is off",
  permission: "Waiting for microphone permission…",
  starting: "Starting voice…",
  listening: "Listening — speak naturally",
  transcribing: "Finishing your voice turn…",
  speaking: "Assistant speaking — you can interrupt",
  ending: "Stopping voice…",
  interrupted: "Voice recording is stopped",
  failed: "Voice stopped",
  uncertain: "Voice start needs confirmation",
}
export function VoiceControls({
  state,
  store,
}: {
  state: WorkspaceState
  store: WorkspaceStore
}) {
  const voice = state.voice
  const busy =
    voiceBusy(voice) || state.conversation?.activeOperation?.kind === "voice"
  const canStart =
    state.account === "ready" &&
    state.phase === "live" &&
    state.conversation?.conversation?.status === "active" &&
    !busy &&
    !state.intent &&
    !state.sending &&
    !state.admission &&
    !state.conversation?.activeOperation &&
    !voice.permissionPending &&
    !voice.cleanupPending &&
    !voice.cleanupFailed
  const canCheck =
    !!voice.intent ||
    !!voice.sessionId ||
    state.conversation?.activeOperation?.kind === "voice"
  return (
    <section
      aria-label="Voice conversation"
      className="space-y-2 rounded-md border bg-muted/20 px-3 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p role="status" aria-live="polite" className="text-sm font-medium">
            {voice.cleanupPending
              ? "Waiting for voice audio to finish…"
              : labels[voice.phase]}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {voice.permissionPending && voice.phase !== "permission"
              ? "The microphone request was canceled. Dismiss the browser permission prompt."
              : busy
                ? "Stop at any time. Your text draft stays here."
                : "Speak and listen in this conversation. Microphone access starts only when you choose Start voice."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canCheck && (
            <Button
              size="sm"
              variant="outline"
              disabled={voice.checking}
              onClick={() => store.checkVoice()}
            >
              <RefreshCwIcon className="mr-2 size-3.5" aria-hidden />
              {voice.checking ? "Checking voice…" : "Check voice"}
            </Button>
          )}
          {busy || voice.permissionPending ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => store.stopVoice()}
              disabled={voice.cleanupPending}
            >
              <SquareIcon className="mr-2 size-3.5" aria-hidden />
              Stop voice
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => store.startVoice()}
              disabled={!canStart}
            >
              <MicIcon className="mr-2 size-3.5" aria-hidden />
              Start voice
            </Button>
          )}
        </div>
      </div>
      {voice.error && (
        <p role="alert" className="text-sm text-destructive">
          {voice.error}
        </p>
      )}
      {voice.caption && (
        <div className="space-y-1 border-t pt-2" aria-live="off">
          <p className="text-[11px] font-medium text-muted-foreground">
            Live caption · provisional
          </p>
          <p className="max-h-32 overflow-y-auto text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
            {voice.caption}
          </p>
        </div>
      )}
    </section>
  )
}
