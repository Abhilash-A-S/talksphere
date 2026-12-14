import {
  BadRequestException, Body, Controller, Get, Injectable, Module, Post, Query, Req, Res,
  UnauthorizedException, ServiceUnavailableException, HttpException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Request, Response, CookieOptions } from 'express';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { Store } from '../store';
import { parse } from '../validation';
import { guestSetup, isAdult, type GuestProfile } from './guest-profile';

export type Session =
  | { actor: string; kind: 'guest'; adult: true; profile: GuestProfile }
  | { actor: string; kind: 'member'; adult: boolean };
const cookieName = 'ts_session';
export const siteOrigin = () => process.env.PUBLIC_ORIGIN ?? 'http://localhost:4200';
const cookieOptions = (): CookieOptions => ({ httpOnly: true, sameSite: 'lax', secure: siteOrigin().startsWith('https:'), path: '/' });
const token = () => randomBytes(32).toString('base64url');

function cookie(header: string | undefined, key: string) {
  return header?.split(';').map(value => value.trim()).find(value => value.startsWith(key + '='))?.slice(key.length + 1);
}

@Injectable()
export class Identity {
  readonly events = new EventEmitter();
  constructor(readonly store: Store) {}

  async throttle(key: string, limit: number, seconds: number) {
    const count = await this.store.redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
      1, 'ts:rate:' + key, seconds,
    ) as number;
    if (count > limit) throw new HttpException('Too many requests. Try again shortly.', 429);
  }

  sessionKey(header?: string) {
    const value = cookie(header, cookieName);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? 'ts:session:' + createHash('sha256').update(value).digest('hex') : undefined;
  }

  async read(header?: string) {
    const key = this.sessionKey(header);
    const data = key && await this.store.redis.get(key);
    if (!data) return null;
    const session = JSON.parse(data) as Session;
    if (session.kind === 'guest' && !session.profile) return null;
    return session;
  }

  async require(header?: string, member = false) {
    const session = await this.read(header);
    if (!session?.adult || (member && session.kind !== 'member')) throw new UnauthorizedException('An eligible session is required.');
    return session;
  }

  async set(req: Request, res: Response, session: Session) {
    const previous = this.sessionKey(req.headers.cookie);
    if (previous) {
      await this.store.redis.del(previous);
      this.events.emit('revoked', previous);
    }
    const value = token();
    const ttl = session.kind === 'guest' ? 8 * 3600 : 7 * 86400;
    await this.store.redis.set(this.sessionKey(cookieName + '=' + value)!, JSON.stringify(session), 'EX', ttl);
    res.cookie(cookieName, value, { ...cookieOptions(), ...(session.kind === 'member' ? { maxAge: ttl * 1000 } : {}) });
  }

  async revoke(req: Request, res: Response) {
    const previous = this.sessionKey(req.headers.cookie);
    if (previous) {
      await this.store.redis.del(previous);
      this.events.emit('revoked', previous);
    }
    res.clearCookie(cookieName, cookieOptions());
  }

  google() {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new ServiceUnavailableException('Google sign-in has not been configured.');
    return new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, siteOrigin() + '/api/auth/google/callback');
  }

  async begin(req: Request, res: Response) {
    await this.throttle('oauth:' + req.ip, 20, 60);
    const google = this.google();
    const state = token();
    const nonce = token();
    const pkce = await google.generateCodeVerifierAsync();
    await this.store.redis.set('ts:oauth:' + state, JSON.stringify({ nonce, verifier: pkce.codeVerifier }), 'EX', 600);
    res.cookie('ts_oauth', state, { ...cookieOptions(), maxAge: 600_000 });
    const url = new URL(google.generateAuthUrl({
      scope: ['openid', 'profile', 'email'], state, code_challenge: pkce.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
    }));
    url.searchParams.set('nonce', nonce);
    res.redirect(url.toString());
  }

  async callback(req: Request, res: Response, state: unknown, code: unknown) {
    const expected = cookie(req.headers.cookie, 'ts_oauth');
    res.clearCookie('ts_oauth', cookieOptions());
    if (typeof state !== 'string' || !expected || state !== expected || typeof code !== 'string') throw new UnauthorizedException();
    const saved = await this.store.redis.getdel('ts:oauth:' + state);
    if (!saved) throw new UnauthorizedException();
    const { nonce, verifier } = JSON.parse(saved) as { nonce: string; verifier: string };
    const google = this.google();
    const { tokens } = await google.getToken({ code, codeVerifier: verifier });
    if (!tokens.id_token) throw new UnauthorizedException();
    const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    if (!payload?.email_verified || (payload as { nonce?: string }).nonce !== nonce) throw new UnauthorizedException();
    const account = await this.store.db.account.upsert({
      where: { googleId: payload.sub }, update: {},
      create: { googleId: payload.sub, name: (payload.name?.trim() || 'TalkSphere member').slice(0, 60) },
    });
    await this.set(req, res, { actor: account.id, kind: 'member', adult: Boolean(account.adultAt) });
    res.redirect('/app');
  }
}

@Controller('auth')
class IdentityController {
  constructor(private readonly identity: Identity) {}
  @Get('session')
  async status(@Req() req: Request) {
    const session = await this.identity.read(req.headers.cookie);
    return { session, googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) };
  }
  @Post('guest')
  async guest(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    await this.identity.throttle('guest:' + req.ip, 10, 60);
    const { nickname, gender, avatar, dateOfBirth } = parse(guestSetup, body);
    if (!isAdult(dateOfBirth)) throw new BadRequestException('TalkSphere is for adults aged 18 and older.');
    const session: Session = { actor: randomUUID(), kind: 'guest', adult: true, profile: { nickname, gender, ...(avatar ? { avatar } : {}) } };
    await this.identity.set(req, res, session);
    return session;
  }
  @Post('adult')
  async adult(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    parse(z.object({ adult: z.literal(true) }), body);
    const session = await this.identity.read(req.headers.cookie);
    if (session?.kind !== 'member') throw new UnauthorizedException();
    await this.identity.store.db.account.update({ where: { id: session.actor }, data: { adultAt: new Date() } });
    const eligible = { ...session, adult: true };
    await this.identity.set(req, res, eligible);
    return eligible;
  }
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.identity.revoke(req, res);
    return { ok: true };
  }
  @Get('google')
  async google(@Req() req: Request, @Res() res: Response) { await this.identity.begin(req, res); }
  @Get('google/callback')
  async callback(@Req() req: Request, @Res() res: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    try { await this.identity.callback(req, res, state, code); }
    catch { res.redirect('/?signIn=failed'); }
  }
}

@Module({ providers: [Identity], controllers: [IdentityController], exports: [Identity] })
export class IdentityModule {}
