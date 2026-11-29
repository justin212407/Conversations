# Private Gemini voice transport

`createGeminiVoiceProvider({ apiKey })` is a server-only adapter. Its public factory fixes the Developer API origins and the two models; it never follows redirects, retries, resumes a provider handle, calls a tool or chooses a fallback. Deployment must supply the existing verified free-project credential. This adapter cannot infer an account's billing state from a key.

- `transcribe(pcm, signal)` accepts bounded mono 16kHz PCM16LE, encodes a correct WAV and returns one validated request-scoped transcript. A STOP response is terminal, not proof of perfect recognition. Unordered native captions are never a replacement.
- `openResponse({ context, signal, onOutput })` creates one fresh activity epoch. `context` contains only prior completed application turns; assistant roles map to Google's model role. Call `pushAudio` with at most 3,200 PCM bytes per chunk and `endInput` once. Input may arrive before `ready`; setup, explicit empty/nonempty history and manual start/audio/end ordering remain owned by the adapter.
- `onOutput` is synchronous. It receives ordered audio frames of at most 4,800 PCM bytes at 24kHz, or a cumulative provisional transcript snapshot. A thrown callback closes the epoch with a fixed failure.
- `result` resolves only after valid nonempty audio/text, generation and turn finality, and joined connection cleanup. It returns the transcript and exact last output frame. The caller must additionally commit the authoritative user and obtain the matching browser playback-drain acknowledgement before completing assistant history. The adapter cannot establish persistence or human hearing.
- `close()` cancels and joins owned requests, sockets, lookup children and timers. Cancellation during a final close join still rejects the result. A failed join remains observable and retains ownership; it is never claimed as successful cleanup.

Each provider instance bounds active I/O owners to 40 (the application's 20 sessions may each own Live and ASR). PCM, JSON, setup buffers, pending input frame count, output and deadlines are bounded. Errors contain fixed application codes and no raw provider objects, URLs, reasons or causes. No audio is recorded or stored here.

Tests cross the same adapter interface using an internal transport constructor and real local HTTP/WebSocket peers, including binary JSON, hostile results, blocked native DNS children and refused close handshakes. Arbitrary test origins are not exported by the package. No test invokes Google or reads account credentials.
