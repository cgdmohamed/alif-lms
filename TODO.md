# TODO

## Whiteboard (post-LiveKit migration)

Evaluate adding an in-room collaborative whiteboard after the LiveKit migration is complete.

Candidate stack:

- Excalidraw for the whiteboard UI: https://github.com/excalidraw/excalidraw and https://docs.excalidraw.com/
- Yjs for collaboration state: https://github.com/yjs/yjs and https://docs.yjs.dev/

Notes:

- This is not part of the approved LiveKit migration scope.
- Keep authorization, course/seat/license gates, and room-scoped access if implemented.
- Do not expose LiveKit tokens, room names, or participant identities through whiteboard state.
