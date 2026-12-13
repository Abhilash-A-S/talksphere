import {
  ForbiddenException,
  Injectable,
  Module,
  OnModuleDestroy,
} from "@nestjs/common";
import type { Server as HttpServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { Server, Socket } from "socket.io";
import { z, type ZodType } from "zod";
import {
  Identity,
  IdentityModule,
  siteOrigin,
  type Session,
} from "../identity/identity";
import { pair, Social, SocialModule } from "../social/social";
import { gender, id, interests, parse } from "../validation";
import { avatarOptions } from "../avatar";
import { compatible, type MatchProfile } from "./match";

type Room = { id: string; members: [string, string]; guest: boolean };
type Call = {
  id: string;
  room: Room;
  from: string;
  to: string;
  kind: "audio" | "video";
  accepted: boolean;
  timer?: NodeJS.Timeout;
  upgrade?: { id: string; from: string; timer: NodeJS.Timeout };
};
type MatchOffer = {
  id: string;
  actors: [string, string];
  names: [string, string];
  avatars: [string | undefined, string | undefined];
  sockets: [Socket, Socket];
  guest: boolean;
  channel: "text" | "audio";
  accepted: Set<string>;
  expiresAt: number;
  timer: NodeJS.Timeout;
};
const empty = z.object({});
const roomRef = z.object({ roomId: id });
const callRef = z.object({ callId: id });
const matchInput = z.object({
  mode: z.enum(["random", "interests"]),
  interests,
  preference: gender.nullable(),
  channel: z.enum(["text", "audio"]).default("text"),
});

@Injectable()
export class Realtime implements OnModuleDestroy {
  private io?: Server;
  private readonly queue = new Map<
    string,
    {
      socket: Socket;
      profile: MatchProfile;
      nickname: string;
      avatarUrl?: string;
    }
  >();
  private readonly offers = new Map<string, MatchOffer>();
  private readonly guestRooms = new Map<string, Room>();
  private readonly calls = new Map<string, Call>();
  private readonly callByActor = new Map<string, string>();
  private pending = Promise.resolve();
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private readonly identity: Identity,
    private readonly social: Social,
  ) {}

  attach(server: HttpServer) {
    const io = (this.io = new Server(server, {
      transports: ["websocket"],
      maxHttpBufferSize: 32_768,
      allowRequest: (request, done) =>
        done(null, request.headers.origin === siteOrigin()),
    }));
    io.use(async (socket, next) => {
      try {
        const session = await this.identity.require(
          socket.request.headers.cookie,
        );
        socket.data.session = session;
        next();
      } catch {
        next(new Error("An eligible session is required."));
      }
    });
    io.on("connection", (socket) => this.connect(socket));
    this.social.events.on("notification", (notice) =>
      io.to(this.actorRoom(notice.ownerId)).emit("notification", notice),
    );
    this.social.events.on("message-deleted", (roomId, messageId) => {
      void this.social.store.db.conversation
        .findUnique({ where: { id: roomId } })
        .then((room) => {
          if (room)
            this.emit([room.firstId, room.secondId], "message-deleted", {
              roomId,
              messageId,
            });
        })
        .catch(() => {});
    });
    this.social.events.on("block", (actor, target) => {
      const offer = this.offers.get(actor);
      if (offer?.actors.includes(target))
        this.finishOffer(offer, "The match is no longer available.");
      const call = this.activeCall(actor);
      if (call && [call.from, call.to].includes(target))
        this.endCall(call, "blocked");
      const room = this.guestRooms.get(actor);
      if (room?.members.includes(target)) this.endGuest(room);
      this.emit([actor, target], "contact-blocked", { actor, target });
    });
    this.identity.events.on("revoked", (key) => {
      for (const socket of io.sockets.sockets.values()) {
        if (this.identity.sessionKey(socket.request.headers.cookie) === key)
          socket.disconnect(true);
      }
    });
    this.heartbeat = setInterval(() => {
      for (const socket of io.sockets.sockets.values()) {
        void this.identity
          .read(socket.request.headers.cookie)
          .then((session) => {
            if (!session?.adult) socket.disconnect(true);
          })
          .catch(() => socket.disconnect(true));
      }
    }, 30_000);
    this.heartbeat.unref();
  }

  onModuleDestroy() {
    clearInterval(this.heartbeat);
    for (const offer of this.offers.values()) clearTimeout(offer.timer);
    for (const call of this.calls.values()) {
      clearTimeout(call.timer);
      clearTimeout(call.upgrade?.timer);
    }
    void this.io?.close();
  }

  private actorRoom(actor: string) {
    return "actor:" + actor;
  }
  private emit(actors: string[], event: string, payload: unknown) {
    this.io
      ?.to(actors.map((actor) => this.actorRoom(actor)))
      .emit(event, payload);
  }
  private online(actor: string) {
    return Boolean(
      this.io?.sockets.adapter.rooms.get(this.actorRoom(actor))?.size,
    );
  }

  private connect(socket: Socket) {
    const session = socket.data.session as Session;
    const { actor } = session;
    const channel = this.actorRoom(actor);
    const old = [...(this.io?.sockets.adapter.rooms.get(channel) ?? [])];
    for (const sid of old) this.io?.sockets.sockets.get(sid)?.disconnect(true);
    void socket.join(channel);
    const on = <T>(
      event: string,
      schema: ZodType<T>,
      handler: (data: T) => Promise<unknown> | unknown,
      limit = 60,
    ) => {
      socket.on(event, async (raw: unknown, acknowledge: unknown) => {
        if (typeof acknowledge !== "function") return;
        try {
          await this.identity.require(socket.request.headers.cookie);
          if (!socket.connected)
            throw new ForbiddenException("The connection closed.");
          await this.identity.throttle(
            "socket:" + actor + ":" + event,
            limit,
            60,
          );
          acknowledge({ ok: true, data: await handler(parse(schema, raw)) });
        } catch (error) {
          const message =
            error instanceof ForbiddenException
              ? error.message
              : error instanceof Error &&
                  "getStatus" in error &&
                  typeof error.getStatus === "function" &&
                  error.getStatus() < 500
                ? error.message
                : "The request could not be completed.";
          acknowledge({ ok: false, error: message });
        }
      });
    };
    on(
      "discover",
      matchInput,
      (options) => this.serial(() => this.discover(socket, session, options)),
      20,
    );
    on("cancel-discovery", empty, () =>
      this.serial(() => {
        this.cancel(actor, socket);
        const offer = this.offers.get(actor);
        if (offer) this.finishOffer(offer, "The match was cancelled.");
      }),
    );
    on(
      "match-respond",
      z.object({ matchId: id, accept: z.boolean() }),
      (response) =>
        this.serial(() =>
          this.respondToMatch(actor, response.matchId, response.accept),
        ),
      20,
    );
    on("leave-guest", empty, () => {
      const room = this.guestRooms.get(actor);
      if (room) this.endGuest(room);
    });
    on(
      "message",
      roomRef.extend({ text: z.string().trim().min(1).max(2000) }),
      async ({ roomId, text }) => {
        const room = await this.room(session, roomId);
        const message = room.guest
          ? {
              id: randomUUID(),
              roomId,
              senderId: actor,
              text,
              createdAt: new Date(),
            }
          : await this.social.store.db.$transaction(async (tx) => {
              const saved = await tx.message.create({
                data: { roomId, senderId: actor, text },
              });
              await tx.conversation.update({
                where: { id: roomId },
                data: { updatedAt: saved.createdAt },
              });
              return saved;
            });
        this.emit(room.members, "message", message);
        const recipient = this.peer(room, actor);
        if (!room.guest && !this.online(recipient)) {
          await this.social
            .notify(recipient, "You have a new message.")
            .catch(() => {});
        }
        return message;
      },
    );
    on(
      "block",
      roomRef,
      async ({ roomId }) => {
        const room = await this.room(session, roomId);
        await this.social.block(session, this.peer(room, actor));
      },
      15,
    );
    on(
      "report",
      roomRef.extend({
        reason: z.enum([
          "harassment",
          "sexual_content",
          "spam",
          "underage",
          "other",
        ]),
        details: z.string().trim().max(1000),
      }),
      async ({ roomId, reason, details }) => {
        const room = await this.room(session, roomId);
        const report = await this.social.store.db.report.create({
          data: {
            reporterId: actor,
            targetId: this.peer(room, actor),
            reason,
            details,
          },
          select: { id: true },
        });
        return report;
      },
      5,
    );
    on(
      "call-request",
      roomRef.extend({ kind: z.enum(["audio", "video"]) }),
      async ({ roomId, kind }) => {
        if (kind === "video" && session.kind === "guest")
          throw new ForbiddenException("Guests can request audio calls only.");
        const room = await this.room(session, roomId);
        const to = this.peer(room, actor);
        if (!this.online(to) || this.activeCall(actor) || this.activeCall(to))
          throw new ForbiddenException(
            "A call is already in progress or the recipient is offline.",
          );
        const call = this.createCall(room, actor, to, kind);
        this.emit([to], "call-incoming", this.callInfo(call));
        return this.callInfo(call);
      },
      12,
    );
    on(
      "call-respond",
      callRef.extend({ accepted: z.boolean() }),
      async ({ callId, accepted }) => {
        const call = this.calls.get(callId);
        if (!call || call.to !== actor || call.accepted)
          throw new ForbiddenException("There is no pending call for you.");
        await this.room(session, call.room.id);
        if (this.calls.get(callId) !== call || call.accepted)
          throw new ForbiddenException("The call is no longer pending.");
        if (!accepted) return this.endCall(call, "declined");
        this.activateCall(call);
      },
      20,
    );
    on(
      "call-end",
      callRef,
      ({ callId }) => {
        const call = this.calls.get(callId);
        if (call?.room.members.includes(actor)) this.endCall(call, "ended");
      },
      30,
    );
    on(
      "call-upgrade",
      callRef,
      async ({ callId }) => {
        const call = this.calls.get(callId);
        if (
          !call?.accepted ||
          call.kind !== "audio" ||
          call.room.guest ||
          !call.room.members.includes(actor) ||
          call.upgrade
        ) {
          throw new ForbiddenException("Video is unavailable for this call.");
        }
        await this.room(session, call.room.id);
        if (
          this.calls.get(callId) !== call ||
          call.kind !== "audio" ||
          call.upgrade
        ) {
          throw new ForbiddenException(
            "A video request is already pending or the call ended.",
          );
        }
        const id = randomUUID();
        const timer = setTimeout(
          () => this.finishUpgrade(call, "unanswered"),
          30_000,
        );
        timer.unref();
        call.upgrade = { id, from: actor, timer };
        this.emit(call.room.members, "call-upgrade-pending", {
          callId,
          upgradeId: id,
          from: actor,
        });
      },
      15,
    );
    on(
      "call-upgrade-respond",
      callRef.extend({ upgradeId: id, accepted: z.boolean() }),
      async ({ callId, upgradeId, accepted }) => {
        const call = this.calls.get(callId);
        if (
          !call?.upgrade ||
          call.upgrade.id !== upgradeId ||
          !call.room.members.includes(actor)
        ) {
          throw new ForbiddenException("There is no pending video request.");
        }
        if (call.upgrade.from === actor) {
          if (accepted)
            throw new ForbiddenException(
              "Only the recipient can accept video.",
            );
          this.finishUpgrade(call, "cancelled");
          return;
        }
        await this.room(session, call.room.id);
        if (this.calls.get(callId) !== call || call.upgrade?.id !== upgradeId) {
          throw new ForbiddenException("The video request expired.");
        }
        this.finishUpgrade(call, accepted ? "accepted" : "declined");
      },
      20,
    );
    on(
      "call-camera",
      callRef.extend({ enabled: z.boolean() }),
      async ({ callId, enabled }) => {
        const call = this.calls.get(callId);
        if (
          !call?.accepted ||
          call.kind !== "video" ||
          !call.room.members.includes(actor)
        ) {
          throw new ForbiddenException("There is no active video call.");
        }
        await this.room(session, call.room.id);
        if (this.calls.get(callId) === call)
          this.emit([this.peer(call.room, actor)], "call-camera", {
            callId,
            enabled,
          });
      },
      24,
    );
    on(
      "call-signal",
      callRef.extend({
        signal: z.union([
          z.object({
            type: z.enum(["offer", "answer"]),
            sdp: z.string().max(24_000),
          }),
          z.object({
            candidate: z.string().max(3000),
            sdpMid: z.string().max(64).nullable().optional(),
            sdpMLineIndex: z
              .number()
              .int()
              .min(0)
              .max(64)
              .nullable()
              .optional(),
            usernameFragment: z.string().max(256).nullable().optional(),
          }),
        ]),
      }),
      async ({ callId, signal }) => {
        const call = this.calls.get(callId);
        if (!call?.accepted || !call.room.members.includes(actor))
          throw new ForbiddenException("The call has not been accepted.");
        if (
          "type" in signal &&
          (signal.type === "offer") !== (call.from === actor)
        )
          throw new ForbiddenException();
        await this.room(session, call.room.id);
        if (this.calls.get(callId) !== call)
          throw new ForbiddenException("The call ended.");
        this.emit([this.peer(call.room, actor)], "call-signal", {
          callId,
          signal,
        });
      },
      180,
    );

    socket.on("disconnect", () => {
      this.cancel(actor, socket);
      const offer = this.offers.get(actor);
      if (offer?.sockets.includes(socket))
        this.finishOffer(offer, "The other person disconnected.");
      if (this.online(actor)) return;
      const room = this.guestRooms.get(actor);
      if (room) this.endGuest(room);
      const call = this.activeCall(actor);
      if (call) this.endCall(call, "disconnected");
    });
  }

  private serial<T>(work: () => Promise<T> | T) {
    const result = this.pending.then(work);
    this.pending = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private cancel(actor: string, socket: Socket) {
    if (this.queue.get(actor)?.socket === socket) this.queue.delete(actor);
  }

  private async discover(
    socket: Socket,
    session: Session,
    options: z.infer<typeof matchInput>,
  ) {
    const { actor, kind } = session;
    if (this.offers.has(actor) || this.activeCall(actor))
      throw new ForbiddenException("Finish your current match or call first.");
    if (this.guestRooms.has(actor))
      throw new ForbiddenException(
        "Leave the current conversation before searching.",
      );
    const member = kind === "member" ? await this.social.profile(actor) : null;
    if (member && !member.hasAvatar)
      throw new ForbiddenException("Add a profile picture before searching.");
    const avatarUrl =
      kind === "guest"
        ? avatarOptions.find((option) => option.id === session.profile.avatar)
            ?.url
        : member?.hasAvatar
          ? member.avatarUrl
          : undefined;
    const profile: MatchProfile = {
      ...options,
      actor,
      kind,
      gender:
        kind === "guest" ? session.profile.gender : (member?.gender ?? null),
    };
    if (profile.mode === "interests" && !profile.interests.length)
      throw new ForbiddenException("Enter at least one interest.");
    if (this.queue.size >= 2000 && !this.queue.has(actor))
      throw new ForbiddenException("Discovery is busy. Try again shortly.");
    this.queue.delete(actor);
    for (const [other, entry] of this.queue) {
      if (!entry.socket.connected) {
        this.queue.delete(other);
        continue;
      }
      if (!compatible(profile, entry.profile) || this.activeCall(other))
        continue;
      if (kind === "member" && (await this.social.blocked(actor, other)))
        continue;
      if (
        kind === "guest" &&
        ((await this.social.store.redis.sismember(
          "ts:guest-block:" + actor,
          other,
        )) ||
          (await this.social.store.redis.sismember(
            "ts:guest-block:" + other,
            actor,
          )))
      )
        continue;
      if (!entry.socket.connected || this.queue.get(other) !== entry) continue;
      if (!socket.connected) return { waiting: false };
      if (this.activeCall(actor))
        throw new ForbiddenException("Finish your current call first.");
      if (this.activeCall(other)) continue;
      this.queue.delete(other);
      const matchId = randomUUID();
      const expiresAt = Date.now() + 25_000;
      const timer = setTimeout(() => {
        const open = this.offers.get(actor);
        if (open?.id === matchId)
          this.finishOffer(open, "The match request expired.");
      }, 25_000);
      timer.unref();
      const offer: MatchOffer = {
        id: matchId,
        actors: [actor, other],
        sockets: [socket, entry.socket],
        names: [
          kind === "guest"
            ? session.profile.nickname
            : (member?.name ?? "Member"),
          entry.nickname,
        ],
        avatars: [avatarUrl, entry.avatarUrl],
        guest: kind === "guest",
        channel: options.channel,
        accepted: new Set(),
        expiresAt,
        timer,
      };
      offer.actors.forEach((participant, index) => {
        this.offers.set(participant, offer);
        this.emit([participant], "match-offered", {
          id: matchId,
          name: offer.names[1 - index],
          avatarUrl: offer.guest ? offer.avatars[1 - index] : undefined,
          channel: offer.channel,
          expiresAt,
        });
      });
      return { waiting: false };
    }
    if (this.activeCall(actor))
      throw new ForbiddenException("Finish your current call first.");
    if (socket.connected) {
      this.queue.set(actor, {
        socket,
        profile,
        avatarUrl,
        nickname:
          kind === "guest"
            ? session.profile.nickname
            : (member?.name ?? "Member"),
      });
    }
    return { waiting: socket.connected };
  }

  private finishOffer(offer: MatchOffer, reason?: string) {
    clearTimeout(offer.timer);
    for (const actor of offer.actors) {
      if (this.offers.get(actor) === offer) this.offers.delete(actor);
    }
    if (reason)
      this.emit(offer.actors, "match-closed", { id: offer.id, reason });
  }

  private async respondToMatch(
    actor: string,
    matchId: string,
    accept: boolean,
  ) {
    const offer = this.offers.get(actor);
    if (!offer || offer.id !== matchId)
      throw new ForbiddenException("This match is no longer available.");
    if (Date.now() >= offer.expiresAt)
      return this.finishOffer(offer, "The match request expired.");
    if (!accept) return this.finishOffer(offer, "The match was skipped.");
    const [a, b] = offer.actors;
    offer.accepted.add(actor);
    if (offer.accepted.size < 2) return;
    if (
      offer.sockets.some((socket) => !socket.connected) ||
      offer.actors.some((id) => this.activeCall(id))
    ) {
      this.finishOffer(offer, "The other person is no longer available.");
      return;
    }

    try {
      const keys = pair(a, b);
      let savedId: string | undefined;
      if (!offer.guest) {
        await this.social.canContact(a, b);
        if (this.offers.get(actor) !== offer) return;
        if (
          offer.sockets.some((socket) => !socket.connected) ||
          offer.actors.some((id) => this.activeCall(id))
        ) {
          this.finishOffer(offer, "The other person is no longer available.");
          return;
        }
        savedId = (
          await this.social.store.db.conversation.upsert({
            where: { firstId_secondId: keys },
            create: keys,
            update: {},
          })
        ).id;
      }
      if (this.offers.get(actor) !== offer) return;
      if (
        offer.sockets.some((socket) => !socket.connected) ||
        offer.actors.some((id) => this.activeCall(id))
      ) {
        this.finishOffer(offer, "The other person is no longer available.");
        return;
      }
      this.finishOffer(offer);
      const room: Room = {
        id: savedId ?? randomUUID(),
        members: offer.actors,
        guest: offer.guest,
      };
      if (room.guest)
        for (const participant of room.members)
          this.guestRooms.set(participant, room);
      room.members.forEach((participant, index) =>
        this.emit([participant], "match", {
          id: room.id,
          guest: room.guest,
          peer: room.members[1 - index],
          name: offer.names[1 - index],
          avatarUrl: offer.avatars[1 - index],
        }),
      );
      if (offer.channel === "audio")
        this.activateCall(this.createCall(room, a, b, "audio"));
    } catch {
      if (this.offers.get(actor) === offer)
        this.finishOffer(offer, "The match could not be opened. Try again.");
    }
  }

  private createCall(room: Room, from: string, to: string, kind: Call["kind"]) {
    const call: Call = {
      id: randomUUID(),
      room,
      from,
      to,
      kind,
      accepted: false,
    };
    for (const actor of room.members) {
      if (this.queue.delete(actor))
        this.emit([actor], "discovery-stopped", null);
      const offer = this.offers.get(actor);
      if (offer)
        this.finishOffer(offer, "The other person is no longer available.");
      this.callByActor.set(actor, call.id);
    }
    this.calls.set(call.id, call);
    call.timer = setTimeout(() => this.endCall(call, "unanswered"), 30_000);
    call.timer.unref();
    return call;
  }

  private activateCall(call: Call) {
    clearTimeout(call.timer);
    call.accepted = true;
    call.timer = setTimeout(
      () => this.endCall(call, "time limit reached"),
      4 * 3600_000,
    );
    call.timer.unref();
    this.emit(call.room.members, "call-ready", {
      ...this.callInfo(call),
      iceServers: this.iceServers(),
    });
  }

  private finishUpgrade(
    call: Call,
    result: "accepted" | "declined" | "cancelled" | "unanswered",
  ) {
    const upgrade = call.upgrade;
    if (!upgrade) return;
    clearTimeout(upgrade.timer);
    call.upgrade = undefined;
    if (result === "accepted") call.kind = "video";
    this.emit(call.room.members, "call-upgrade-result", {
      callId: call.id,
      upgradeId: upgrade.id,
      result,
    });
  }

  private peer(room: Room, actor: string) {
    return room.members[0] === actor ? room.members[1] : room.members[0];
  }

  private async room(session: Session, roomId: string): Promise<Room> {
    if (session.kind === "guest") {
      const room = this.guestRooms.get(session.actor);
      if (!room || room.id !== roomId)
        throw new ForbiddenException("This guest conversation has ended.");
      return room;
    }
    const { room, peer } = await this.social.conversation(
      session.actor,
      roomId,
    );
    await this.social.canContact(session.actor, peer);
    return { id: room.id, members: [session.actor, peer], guest: false };
  }

  private endGuest(room: Room) {
    for (const actor of room.members) {
      this.guestRooms.delete(actor);
      const call = this.activeCall(actor);
      if (call) this.endCall(call, "conversation-ended");
    }
    this.emit(room.members, "guest-ended", { roomId: room.id });
  }

  private activeCall(actor: string) {
    return this.calls.get(this.callByActor.get(actor) ?? "");
  }

  private callInfo(call: Call) {
    return {
      id: call.id,
      roomId: call.room.id,
      from: call.from,
      to: call.to,
      kind: call.kind,
      canVideo: !call.room.guest,
    };
  }

  private endCall(call: Call, reason: string) {
    clearTimeout(call.timer);
    clearTimeout(call.upgrade?.timer);
    this.calls.delete(call.id);
    this.callByActor.delete(call.from);
    this.callByActor.delete(call.to);
    this.emit(call.room.members, "call-ended", { callId: call.id, reason });
  }

  private iceServers() {
    const stun = process.env.STUN_URL ?? "stun:stun.l.google.com:19302";
    const { TURN_URL, TURN_SECRET } = process.env;
    if (!TURN_URL || !TURN_SECRET) return [{ urls: stun }];
    const username = Math.floor(Date.now() / 1000 + 4 * 3600) + ":talksphere";
    const credential = createHmac("sha1", TURN_SECRET)
      .update(username)
      .digest("base64");
    return [
      { urls: stun },
      { urls: TURN_URL.split(","), username, credential },
    ];
  }
}

@Module({
  imports: [SocialModule, IdentityModule],
  providers: [Realtime],
  exports: [Realtime],
})
export class RealtimeModule {}
