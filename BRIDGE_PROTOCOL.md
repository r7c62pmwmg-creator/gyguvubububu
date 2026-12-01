# Bridge Protocol v1

## Transport
- Transport: `window.postMessage` between the PWA window and a Douyin tab opened by that PWA.
- PWA origin: exact configured GitHub Pages origin (for example `https://username.github.io`).
- Douyin origin: `https://www.douyin.com`.
- This transport is conditional: iOS may open an external Safari context from a standalone PWA and return no usable `WindowProxy`. In that case the bridge remains disconnected. No cross-origin storage, DOM access, or hidden relay is assumed.

## Envelope
```ts
type BridgeMessage = {
  protocol: "douyin-pwa-bridge";
  version: 1;
  type: string;
  sessionId: string | null;
  sequence: number;
  timestamp: string;
  payload: Record<string, unknown>;
};
```

## Handshake
1. PWA creates a cryptographically random session ID.
2. PWA opens `https://www.douyin.com/` and retains the returned WindowProxy.
3. PWA sends `bridge.hello` to the exact Douyin origin.
4. Userscript verifies `event.source === window.opener` and `event.origin === configured PWA origin`.
5. Userscript replies `bridge.ready` with the same session ID.
6. Both sides reject wrong protocol/version/session and unexpected origins.

## Allowlisted messages
- `bridge.hello`, `bridge.ready`
- `page.state`
- `video.state`, `video.error`
- `route.changed`
- `diagnostic.ping`

No message can execute JavaScript, arbitrary selectors, network requests, or player mutations.

## Privacy and limits
- Video source URL is not transmitted. Only its hostname is included.
- No cookies, account identifiers, captions, comments, or page text are transmitted.
- Adapter rate limit: 120 outbound messages/minute.
- PWA validates payload size/type and throttles event rendering.
- Session ID is ephemeral and not persisted.

## Versioning
Breaking changes require protocol version increment. Adapter version and capabilities are reported in `bridge.ready`.
