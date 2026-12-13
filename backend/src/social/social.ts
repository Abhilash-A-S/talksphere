import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException,
  Param, Patch, Post, Put, Query, Req, Res,
} from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import sharp = require('sharp');
import { z } from 'zod';
import { Identity, IdentityModule, type Session } from '../identity/identity';
import { Store } from '../store';
import { gender, id, interests, parse } from '../validation';
import { avatarOptions, presetAvatar } from '../avatar';

export function pair(a: string, b: string) {
  return a < b ? { firstId: a, secondId: b } : { firstId: b, secondId: a };
}

const publicProfile = { id: true, name: true, gender: true, interests: true } as const;

@Injectable()
export class Social {
  readonly events = new EventEmitter();
  constructor(readonly store: Store) {}

  blocked(a: string, b: string) {
    return this.store.db.block.findFirst({ where: { OR: [
      { ownerId: a, targetId: b }, { ownerId: b, targetId: a },
    ] } });
  }

  async profile(actor: string) {
    const profile = await this.store.db.account.findUnique({ where: { id: actor }, select: publicProfile });
    if (!profile) throw new NotFoundException('Profile not found.');

    const result = await this.store.db.account.count({ where: { id: actor, avatar: { not: null } } });
    return { ...profile, hasAvatar: result > 0, avatarUrl: '/api/people/' + actor + '/avatar' };
  }

  async conversation(actor: string, roomId: string) {
    const room = await this.store.db.conversation.findFirst({ where: {
      id: roomId, OR: [{ firstId: actor }, { secondId: actor }],
    } });
    if (!room) throw new NotFoundException('Conversation not found.');
    return { room, peer: room.firstId === actor ? room.secondId : room.firstId };
  }

  async notify(ownerId: string, text: string) {
    const notice = await this.store.db.notification.create({ data: { ownerId, text } });
    this.events.emit('notification', notice);
  }

  async block(session: Session, target: string) {
    const actor = session.actor;
    if (actor === target) throw new ForbiddenException();
    if (session.kind === 'guest') {
      await this.store.redis.sadd('ts:guest-block:' + actor, target);
      await this.store.redis.expire('ts:guest-block:' + actor, 8 * 3600);
    } else {
      const keys = { ownerId: actor, targetId: target };
      await this.store.db.$transaction([
        this.store.db.block.upsert({ where: { ownerId_targetId: keys }, create: keys, update: {} }),
        this.store.db.friendship.deleteMany({ where: pair(actor, target) }),
      ]);
    }
    this.events.emit('block', actor, target);
  }

  async canContact(actor: string, target: string) {
    if (actor === target || await this.blocked(actor, target)) throw new ForbiddenException('This contact is unavailable.');
  }
}

@Controller()
class SocialController {
  constructor(private readonly social: Social, private readonly identity: Identity) {}
  get db() { return this.social.store.db; }
  member(req: Request) { return this.identity.require(req.headers.cookie, true); }

  @Get('profile')
  async profile(@Req() req: Request) {
    return this.social.profile((await this.member(req)).actor);
  }

  @Patch('profile')
  async update(@Req() req: Request, @Body() body: unknown) {
    const { actor } = await this.member(req);
    const data = parse(z.object({ name: z.string().trim().min(2).max(60), gender: gender.nullable(), interests }), body);
    await this.db.account.update({ where: { id: actor }, data });
    return this.social.profile(actor);
  }

  @Get('profile/avatars')
  avatars() { return avatarOptions; }

  @Get('profile/avatars/:preset')
  async avatarPreview(@Res() res: Response, @Param('preset') preset: string) {
    const avatar = presetAvatar(preset);
    if (!avatar) throw new NotFoundException('Avatar not found.');
    res.set('Cache-Control', 'public, max-age=3600').type('image/webp').send(await avatar);
  }

  @Put('profile/avatar')
  async upload(@Req() req: Request, @Body() body: unknown) {
    const { actor } = await this.member(req);
    await this.identity.throttle('avatar:' + actor, 8, 60);
    const selection = parse(z.union([
      z.strictObject({ base64: z.base64().max(1_398_104) }),
      z.strictObject({ preset: z.string().min(1).max(20) }),
    ]), body);
    const avatar = 'preset' in selection
      ? await presetAvatar(selection.preset)
      : await this.photo(selection.base64);
    if (!avatar) throw new BadRequestException('Choose an available avatar.');
    await this.db.account.update({ where: { id: actor }, data: { avatar: new Uint8Array(avatar) } });
    return this.social.profile(actor);
  }

  private async photo(base64: string) {
    try {
      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length > 1_048_576) throw new Error('Photo is too large.');
      const image = sharp(bytes, { limitInputPixels: 16_000_000 });
      const info = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(info.format ?? '')) throw new Error('Invalid format');
      return await image.rotate().resize(256, 256, { fit: 'cover' }).webp().toBuffer();
    } catch {
      throw new BadRequestException('Choose a valid JPEG, PNG or WebP image up to 1 MB.');
    }
  }

  @Get('people/:target/avatar')
  async picture(@Req() req: Request, @Res() res: Response, @Param('target') raw: string) {
    const { actor } = await this.member(req);
    const target = parse(id, raw);
    if (actor !== target) {
      await this.social.canContact(actor, target);
      const contact = await this.db.conversation.findUnique({ where: { firstId_secondId: pair(actor, target) } });
      if (!contact) throw new NotFoundException();
    }
    const person = await this.db.account.findUnique({ where: { id: target }, select: { avatar: true } });
    if (!person?.avatar) return res.status(204).end();
    res.set('Cache-Control', 'private, no-store').type('image/webp').send(Buffer.from(person.avatar));
  }

  @Get('conversations')
  async conversations(@Req() req: Request) {
    const { actor } = await this.member(req);
    const rows = await this.db.conversation.findMany({
      where: { OR: [{ firstId: actor }, { secondId: actor }] }, orderBy: { updatedAt: 'desc' }, take: 100,
    });
    const blocks = await this.db.block.findMany({ where: { OR: [{ ownerId: actor }, { targetId: actor }] } });
    const blocked = new Set(blocks.map(row => row.ownerId === actor ? row.targetId : row.ownerId));
    const peers = rows.map(row => row.firstId === actor ? row.secondId : row.firstId);
    const accounts = await this.db.account.findMany({ where: { id: { in: peers } }, select: publicProfile });
    const byId = new Map(accounts.map(account => [account.id, account]));
    return rows.flatMap((row, index) => {
      const peer = peers[index];
      if (blocked.has(peer)) return [];
      return [{ id: row.id, peer, name: byId.get(peer)?.name ?? 'Member', updatedAt: row.updatedAt }];
    });
  }

  @Get('conversations/:room/messages')
  async messages(@Req() req: Request, @Param('room') roomId: string, @Query('before') before?: string) {
    const { actor } = await this.member(req);
    const { room, peer } = await this.social.conversation(actor, parse(id, roomId));
    await this.social.canContact(actor, peer);
    const cleared = actor === room.firstId ? room.firstClearedAt : room.secondClearedAt;
    const anchor = before ? await this.db.message.findFirst({ where: { roomId, id: parse(id, before) } }) : null;
    if (before && !anchor) throw new NotFoundException('Message cursor expired.');
    return (await this.db.message.findMany({
      where: {
        roomId,
        ...(cleared ? { createdAt: { gt: cleared } } : {}),
        ...(anchor ? { OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50,
      select: { id: true, roomId: true, senderId: true, text: true, createdAt: true },
    })).reverse();
  }

  @Delete('conversations/:room/messages/:message')
  async removeMessage(@Req() req: Request, @Param('room') roomId: string, @Param('message') message: string) {
    const { actor } = await this.member(req);
    await this.social.conversation(actor, parse(id, roomId));
    const result = await this.db.message.deleteMany({ where: { id: parse(id, message), roomId, senderId: actor } });
    if (!result.count) throw new NotFoundException();
    this.social.events.emit('message-deleted', roomId, message);
    return { ok: true };
  }

  @Delete('conversations/:room/history')
  async clear(@Req() req: Request, @Param('room') roomId: string) {
    const { actor } = await this.member(req);
    const { room } = await this.social.conversation(actor, parse(id, roomId));
    await this.db.conversation.update({ where: { id: room.id }, data: actor === room.firstId
      ? { firstClearedAt: new Date() } : { secondClearedAt: new Date() } });
    return { ok: true };
  }

  @Get('friends')
  async friends(@Req() req: Request) {
    const { actor } = await this.member(req);
    const rows = await this.db.friendship.findMany({ where: { OR: [{ firstId: actor }, { secondId: actor }] }, take: 200 });
    return Promise.all(rows.map(async row => {
      const peer = row.firstId === actor ? row.secondId : row.firstId;
      return { peer, name: (await this.social.profile(peer)).name, accepted: row.accepted, incoming: row.requesterId !== actor };
    }));
  }

  @Post('friends/:target')
  async request(@Req() req: Request, @Param('target') raw: string) {
    const { actor } = await this.member(req);
    const target = parse(id, raw);
    await this.identity.throttle('friends:' + actor, 20, 60);
    await this.social.canContact(actor, target);
    const keys = pair(actor, target);
    if (!await this.db.conversation.findUnique({ where: { firstId_secondId: keys } })) throw new NotFoundException();
    const created = await this.db.friendship.createMany({
      data: { ...keys, requesterId: actor }, skipDuplicates: true,
    });
    if (created.count) await this.social.notify(target, (await this.social.profile(actor)).name + ' sent you a friend request.');
    return { ok: true, created: created.count > 0 };
  }

  @Patch('friends/:target')
  async accept(@Req() req: Request, @Param('target') raw: string) {
    const { actor } = await this.member(req);
    const target = parse(id, raw);
    await this.social.canContact(actor, target);
    const changed = await this.db.friendship.updateMany({
      where: { ...pair(actor, target), requesterId: target, accepted: false }, data: { accepted: true },
    });
    if (!changed.count) throw new NotFoundException('No pending incoming request.');
    await this.social.notify(target, (await this.social.profile(actor)).name + ' accepted your friend request.');
    return { ok: true };
  }

  @Delete('friends/:target')
  async unfriend(@Req() req: Request, @Param('target') raw: string) {
    const { actor } = await this.member(req);
    await this.db.friendship.deleteMany({ where: pair(actor, parse(id, raw)) });
    return { ok: true };
  }

  @Get('notifications')
  async notifications(@Req() req: Request) {
    const { actor } = await this.member(req);
    return this.db.notification.findMany({ where: { ownerId: actor }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Patch('notifications')
  async read(@Req() req: Request) {
    const { actor } = await this.member(req);
    await this.db.notification.updateMany({ where: { ownerId: actor, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  @Get('blocks')
  async blocks(@Req() req: Request) {
    const { actor } = await this.member(req);
    const rows = await this.db.block.findMany({ where: { ownerId: actor } });
    return Promise.all(rows.map(async row => ({
      peer: row.targetId, name: (await this.social.profile(row.targetId)).name,
    })));
  }

  @Delete('blocks/:target')
  async unblock(@Req() req: Request, @Param('target') raw: string) {
    const { actor } = await this.member(req);
    await this.db.block.deleteMany({ where: { ownerId: actor, targetId: parse(id, raw) } });
    return { ok: true };
  }
}

@Module({ imports: [IdentityModule], providers: [Social], controllers: [SocialController], exports: [Social] })
export class SocialModule {}
