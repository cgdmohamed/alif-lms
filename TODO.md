# TODO

## Whiteboard

Implemented as a **native LiveKit video source**, not as a separate collaborative system. Excalidraw is embedded in the admin studio, its scene is rendered into a dedicated 1080p canvas, and that canvas is captured with `HTMLCanvasElement.captureStream()` and published through the existing room as `Track.Source.ScreenShare`. Learners and Room Composite Egress receive it like any other screen share.

Deliberately out of scope (do not add):

- Yjs/Hocuspocus or any collaboration server: the board is local to the broadcaster.
- WebViews, extra databases, separate whiteboard recordings, or post-processing.
- Exposing LiveKit tokens, room names, or participant identities through board state.

Future polish (optional): persist a broadcaster's board between sessions, and add a shared-annotation mode if a real use case appears.
