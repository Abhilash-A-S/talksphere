# TalkSphere V2 architecture

Angular 21 uses lazy standalone pages with OnPush change detection. The entry page handles session startup. The workspace composes discovery, chat and account controls. An API service handles authenticated HTTP requests, and Socket.IO and media services handle realtime events and WebRTC lifecycle.

NestJS 11 is a modular monolith. Identity owns Google OAuth and opaque sessions, Social owns the member profile, durable conversations, friendships, notifications and moderation, and Realtime owns matchmaking, message delivery and consent-gated call signaling. Prisma owns database access. Caddy serves Angular and proxies API and WebSocket requests on the same origin.

- **PostgreSQL** holds member profiles and avatars, membership of saved conversations, member messages, friendships, member blocks, notifications and explicit moderation reports.
- **Redis** holds short-lived sessions, one-time OAuth state, guest blocks and rate limits. Guest messages and media are never stored there.
- **Live state** is process-local. For horizontal scaling, move discovery, membership and call state into shared coordination, then add a Socket.IO adapter. A guest disconnect ends the temporary conversation. A reconnecting member can fetch durable history.
- **Signaling** verifies session eligibility and room membership. A recipient must actively accept before signaling is relayed. Guests may request audio only. Browsers handle media and open devices after acceptance. TURN can relay media when a direct connection fails.
